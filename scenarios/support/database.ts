import { docker } from './docker.js';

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

function inDatabase(container: string, ...command: string[]): string {
  return docker('exec', container, 'sh', '-c', AS_IMAGE_USER, 'sh', ...command);
}

export function query(container: string, sql: string): string {
  return inDatabase(container, 'psql', '-X', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=1', '-c', sql);
}

/** Current time of the database in milliseconds since the epoch. */
export function databaseClock(container: string): number {
  return Number(query(container, 'select floor(extract(epoch from clock_timestamp()) * 1000)::bigint'));
}

/** Structure and data of the database as text, equal for equal contents. */
export function dumpDatabase(container: string): string {
  return inDatabase(container, 'pg_dump', `--exclude-schema=${QUEUE_SCHEMA}`)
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
