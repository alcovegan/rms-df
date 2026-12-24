import { fileURLToPath } from 'node:url';

import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Client } from 'pg';

const CONNECT_TIMEOUT_MS = 5_000;
/** A migration waits for its turn no longer than that, otherwise it would hold up everybody who comes after it. */
const LOCK_TIMEOUT_MS = 10_000;
/** Enough to rebuild a large table. */
const STATEMENT_TIMEOUT_MS = 10 * 60_000;
/** For a database that hangs and does not count its own time any more. */
const ANSWER_TIMEOUT_MS = STATEMENT_TIMEOUT_MS + 5_000;
const MIGRATIONS_FOLDER = fileURLToPath(new URL('../../migrations', import.meta.url));

/** Brings the structure of the database up to date. Applied migrations are skipped, so it is safe to repeat. */
export async function applyMigrations(databaseUrl: string): Promise<void> {
  const client = new Client({
    connectionString: databaseUrl,
    connectionTimeoutMillis: CONNECT_TIMEOUT_MS,
    lock_timeout: LOCK_TIMEOUT_MS,
    statement_timeout: STATEMENT_TIMEOUT_MS,
    query_timeout: ANSWER_TIMEOUT_MS,
  });
  await client.connect();
  try {
    await migrate(drizzle(client), { migrationsFolder: MIGRATIONS_FOLDER });
  } finally {
    await client.end();
  }
}
