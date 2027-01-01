import { run } from './commands.js';
import { docker } from './docker.js';
import { type Mapping, parseObjects } from './json.js';

/** Uses the credentials the official image was started with, so the scenarios do not depend on their values. */
const AS_IMAGE_USER = [
  'export PGUSER="${POSTGRES_USER:-postgres}"',
  'export PGDATABASE="${POSTGRES_DB:-$PGUSER}"',
  'export PGPASSWORD="${POSTGRES_PASSWORD:-}"',
  'exec "$@"',
].join('; ');

const PROBE_SCHEMA = 'scenario_probe';
/** The queue library keeps its own housekeeping rows here, they change without any migration. */
const QUEUE_SCHEMA = 'pgboss';
/** The helpers sign in while they work, see `sessions.ts`: these rows are theirs and no part of what is compared. */
const OWN_ROWS = 'rms.user_sessions';

function inDatabase(container: string, ...command: string[]): string {
  return docker('exec', container, 'sh', '-c', AS_IMAGE_USER, 'sh', ...command);
}

export function query(container: string, sql: string): string {
  return inDatabase(container, 'psql', '-X', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=1', '-c', sql);
}

/**
 * The same from the database `postgres`, next to the one of RMS. A connection to that one would keep others from copying it.
 */
export function queryFromOutside(container: string, sql: string): string {
  return inDatabase(container, 'psql', '-X', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=1', '-d', 'postgres', '-c', sql);
}

/** Runs the SQL without waiting for it here. The promise ends together with it. */
export async function queryInBackground(container: string, sql: string): Promise<void> {
  const { exitCode, output } = await run('docker', ['exec', container, 'sh', '-c', AS_IMAGE_USER, 'sh', 'psql', '-X', '-q', '-v', 'ON_ERROR_STOP=1', '-c', sql]);
  if (exitCode !== 0) throw new Error(`The SQL in the background ended with ${exitCode}: ${output}`);
}

/** Result of the SQL as another role of the database, like a program that has logged in under it. */
export function queryAs(role: string, container: string, sql: string): string {
  return inDatabase(container, 'psql', '-X', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=1', '-v', 'VERBOSITY=verbose', '-U', role, '-c', sql);
}

/**
 * Whose connections the server uses. Scenarios themselves connect from inside of the container, without an address, and
 * the health check of the container never gets as far as having a name.
 */
export function rolesOfServer(container: string): string[] {
  return query(
    container,
    `select distinct usename from pg_stat_activity
     where datname = current_database() and backend_type = 'client backend' and client_addr is not null and usename is not null`,
  ).split('\n');
}

/**
 * Adds copies of a row of the table with other ids and names, of any row unless told which. The other columns stay as
 * they are, so the scenario need not know them.
 */
export function addCopiesOfRow(
  container: string,
  table: string,
  copies: readonly { readonly id: string; readonly name: string }[],
  sourceId?: string,
): void {
  const source = sourceId === undefined ? `(select id from ${table} order by id limit 1)` : `'${sourceId}'`;
  const values = copies.map(({ id, name }) => `('${id}', '${name}')`).join(', ');
  const added = query(
    container,
    `insert into ${table}
     select (jsonb_populate_record(t, jsonb_build_object('id', copy.id, 'name', copy.name))).*
     from ${table} t cross join (values ${values}) as copy (id, name) where t.id = ${source} returning id`,
  );
  if (added.split('\n').length !== copies.length || added === '') throw new Error(`There is no row in ${table} to copy`);
}

export function addCopyOfRow(container: string, table: string, copy: { readonly id: string; readonly name: string }): void {
  addCopiesOfRow(container, table, [copy]);
}

/** Current time of the database in milliseconds since the epoch. */
export function databaseClock(container: string): number {
  return Number(query(container, 'select floor(extract(epoch from clock_timestamp()) * 1000)::bigint'));
}

/** Structure and data of the database as text, equal for equal contents. */
export function dumpDatabase(container: string): string {
  return dump(container);
}

/** Only the structure, together with the rights of every role. */
export function dumpStructure(container: string): string {
  return dump(container, '--schema-only');
}

function dump(container: string, ...options: string[]): string {
  return inDatabase(container, 'pg_dump', `--exclude-schema=${QUEUE_SCHEMA}`, `--exclude-table-data=${OWN_ROWS}`, ...options)
    .split('\n')
    .filter((line) => !/^\\(un)?restrict /.test(line)) // a random key, new in every dump
    .join('\n');
}

export function countTables(container: string): number {
  return Number(
    query(
      container,
      `select count(*) from pg_tables where schemaname not in ('pg_catalog', 'information_schema', '${PROBE_SCHEMA}')`,
    ),
  );
}

/** Leaves a row that only survives if nobody recreates the database. */
export function leaveMark(container: string, mark: string): void {
  query(
    container,
    `create schema ${PROBE_SCHEMA}; create table ${PROBE_SCHEMA}.mark (value text); ` +
      `insert into ${PROBE_SCHEMA}.mark values ('${mark}')`,
  );
}

export function readMark(container: string): string {
  return query(container, `select value from ${PROBE_SCHEMA}.mark`);
}

export type Row = Mapping;
export type Tables = Readonly<Record<string, readonly Row[]>>;

/** The queue library and the marks of scenarios are left out. */
function tableNames(container: string): string[] {
  return query(
    container,
    `select format('%I.%I', schemaname, tablename) from pg_tables
     where schemaname not in ('pg_catalog', 'information_schema', '${PROBE_SCHEMA}', '${QUEUE_SCHEMA}')
       and schemaname || '.' || tablename <> '${OWN_ROWS}' order by 1`,
  )
    .split('\n')
    .filter((name) => name !== '');
}

/** Contents of all tables, rows in a stable order. */
export function readTables(container: string): Tables {
  return Object.fromEntries(tableNames(container).map((name) => [name, readRows(container, name)]));
}

export function readRows(container: string, table: string): readonly Row[] {
  return parseObjects(
    query(container, `select coalesce(jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text), '[]') from ${table} t`),
  );
}

/** Number of rows in every table, all of them at the same moment. */
export function countRows(container: string): Map<string, number> {
  const counts = tableNames(container).map((name) => `select '${name}', count(*) from ${name}`);
  const rows = query(container, counts.join(' union all ')).split('\n');
  return new Map(
    rows.map((row) => {
      const [name = '', count = ''] = row.split('|');
      return [name, Number(count)];
    }),
  );
}

/** Tables whose number of rows has changed. */
export function changedTables(before: ReadonlyMap<string, number>, after: ReadonlyMap<string, number>): string[] {
  return [...after].filter(([name, count]) => count !== before.get(name)).map(([name]) => name);
}

/**
 * Moves a time that the database keeps somewhere back by the given number of days, as if it had been written then.
 * The column is found by the value itself, so the scenario need not know where it is.
 */
export function moveTimeBack(container: string, isoTime: string, days: number): void {
  const columns = query(
    container,
    `select format('%I.%I|%I', table_schema, table_name, column_name) from information_schema.columns
     where data_type like 'timestamp%' and table_schema not in ('pg_catalog', 'information_schema', '${QUEUE_SCHEMA}')`,
  )
    .split('\n')
    .filter((name) => name !== '');
  const moved = columns.filter((name) => {
    const [table = '', column = ''] = name.split('|');
    // The API may cut the time to milliseconds.
    const isSameTime = `abs(extract(epoch from (${column}::timestamptz - '${isoTime}'::timestamptz))) < 0.002`;
    const change = `update ${table} set ${column} = ${column} - interval '${days} days' where ${isSameTime} returning 1`;
    return query(container, `set timezone = 'UTC'; ${change}`) !== '';
  });
  if (moved.length === 0) throw new Error(`No table of RMS keeps the time ${isoTime}`);
}
