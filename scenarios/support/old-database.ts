import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { run } from './commands.js';
import { query, readRows, type Row } from './database.js';
import { databaseContainer, removeProject } from './docker.js';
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
 * Leaves a volume as `pnpm dev` of an earlier version left it: only the first migrations and what people had
 * recorded. The queue makes its tables itself. The container is gone, the data stays. Start `pnpm dev` with the same project to go on with it.
 */
export async function prepareOldDatabase({ directory, project, port, migrations, fill }: OldDatabaseOptions): Promise<void> {
  const env = { ...cleanEnvironment(), COMPOSE_PROJECT_NAME: project, DATABASE_PORT: String(port) };
  const compose = async (...args: string[]) => {
    const { exitCode, output } = await run('docker', ['compose', ...args], { cwd: directory, env });
    if (exitCode !== 0) throw new Error(`docker compose ${args[0]} ended with ${exitCode}: ${output}`);
  };
  try {
    await compose('up', '--detach', '--wait', 'database');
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
    await compose('down');
  } catch (error) {
    removeProject(project);
    throw error;
  }
}

/** Columns that the table does not have (yet) are left out, and so are those that only the database itself may fill. */
export function insertRows(container: string, table: string, rows: readonly Row[]): void {
  const json = JSON.stringify(rows).replaceAll("'", "''");
  const columns = query(
    container,
    `select string_agg(quote_ident(attname), ', ' order by attnum) from pg_attribute
     where attrelid = '${table}'::regclass and attnum > 0 and not attisdropped and attidentity = ''`,
  );
  query(container, `insert into ${table} (${columns}) select ${columns} from jsonb_populate_recordset(null::${table}, '${json}')`);
}

/** The columns that are not named get their usual values. All rows name the same ones. */
export function addRows(container: string, table: string, rows: readonly Row[]): void {
  const columns = Object.keys(rows[0] ?? {}).join(', ');
  const json = JSON.stringify(rows).replaceAll("'", "''");
  query(container, `insert into ${table} (${columns}) select ${columns} from jsonb_populate_recordset(null::${table}, '${json}')`);
}

/** Copies the rows that are wanted from one database into another. */
export function copyRows(from: string, to: string, table: string, isWanted: (row: Row) => boolean): void {
  const rows = readRows(from, table).filter(isWanted);
  insertRows(to, table, table === 'rms.venues' ? venuesFor(from, to, rows) : rows);
}

/**
 * Before ticket 16 a venue had the name of its city, since then it has a reference to an entry. The venues are told in the
 * words of the database that gets them.
 */
function venuesFor(from: string, to: string, rows: readonly Row[]): readonly Row[] {
  const hasEntries = query(to, `select count(*) from pg_attribute where attrelid = 'rms.venues'::regclass and attname = 'city_id' and not attisdropped`) === '1';
  if (rows.every((row) => row['city_id'] === undefined)) return rows;
  const names = new Map(readRows(from, 'rms.cities').map((city) => [city['id'], String(city['name'])]));
  return rows.map((row) => {
    const name = (names.get(row['city_id']) ?? '').replaceAll("'", "''");
    if (!hasEntries) return { ...row, city: names.get(row['city_id']) };
    // The one that is there already may have another id than in the database of the venue.
    let id = query(to, `select id from rms.cities where name = '${name}'`);
    if (id === '') id = query(to, `insert into rms.cities (id, name) values ('${String(row['city_id'])}', '${name}') returning id`);
    return { ...row, city_id: id };
  });
}
