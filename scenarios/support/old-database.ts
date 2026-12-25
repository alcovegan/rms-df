import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { run } from './commands.js';
import { query, readRows, type Row } from './database.js';
import { databaseContainer, docker, removeProject } from './docker.js';
import { parseObject, parseObjects } from './json.js';
import { cleanEnvironment } from './system.js';

export interface OldDatabaseOptions {
  /** Of a checkout with installed packages. */
  readonly directory: string;
  readonly project: string;
  readonly port: number;
  /** How many of the migrations there were then. Merged migrations never change. */
  readonly migrations: number;
  /** Puts something into it. The tables are as they were then. */
  readonly fill: (container: string) => void;
}

/**
 * Leaves a volume as `pnpm dev` of an earlier version left it: only the first migrations, what people had recorded, and
 * the queue. The container is gone, the data stays. Start `pnpm dev` with the same project to go on with it.
 */
export async function prepareOldDatabase({ directory, project, port, migrations, fill }: OldDatabaseOptions): Promise<void> {
  const env = { ...cleanEnvironment(), COMPOSE_PROJECT_NAME: project, DATABASE_PORT: String(port) };
  const execute = async (command: string, args: readonly string[], cwd = directory) => {
    const { exitCode, output } = await run(command, args, { cwd, env });
    if (exitCode !== 0) throw new Error(`${command} ${args[0]} ended with ${exitCode}: ${output}`);
  };
  try {
    await execute('docker', ['compose', 'up', '--detach', '--wait', 'database']);
    const container = databaseContainer(project);
    const folder = join(directory, 'apps/server/migrations');
    const { entries } = parseObject(readFileSync(join(folder, 'meta/_journal.json'), 'utf8'));
    query(
      container,
      'create schema drizzle; create table drizzle.__drizzle_migrations (id serial primary key, hash text not null, created_at bigint)',
    );
    for (const { tag, when } of parseObjects(JSON.stringify(entries)).slice(0, migrations)) {
      query(container, readFileSync(join(folder, `${String(tag)}.sql`), 'utf8'));
      query(container, `insert into drizzle.__drizzle_migrations (hash, created_at) values ('${String(tag)}', ${Number(when)})`);
    }
    fill(container);

    const [user, database] = query(container, 'select current_user, current_database()').split('|');
    const password = docker('exec', container, 'printenv', 'POSTGRES_PASSWORD');
    const queue = `
      const { PgBoss } = await import('pg-boss');
      const boss = new PgBoss('postgres://${user}:${password}@127.0.0.1:${port}/${database}');
      await boss.start();
      await boss.stop();`;
    await execute('node', ['--input-type=module', '--eval', queue], join(directory, 'apps/server'));
    await execute('docker', ['compose', 'down']);
  } catch (error) {
    removeProject(project);
    throw error;
  }
}

/** Columns that the table does not have (yet) are left out. */
export function insertRows(container: string, table: string, rows: readonly Row[]): void {
  const json = JSON.stringify(rows).replaceAll("'", "''");
  query(container, `insert into ${table} select * from jsonb_populate_recordset(null::${table}, '${json}')`);
}

/** Copies the rows that are wanted from one database into another. */
export function copyRows(from: string, to: string, table: string, isWanted: (row: Row) => boolean): void {
  insertRows(to, table, readRows(from, table).filter(isWanted));
}
