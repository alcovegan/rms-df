import { fileURLToPath } from 'node:url';

import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Client } from 'pg';

import { createScramVerifier } from './scram.ts';

/** The server works under it. One of the migrations makes it and says what it may do. */
export const SERVER_ROLE = 'rms_app';

const CONNECT_TIMEOUT_MS = 5_000;
/** A migration waits for its turn no longer than that, otherwise it would hold up everybody who comes after it. */
const LOCK_TIMEOUT_MS = 10_000;
/** Enough to rebuild a large table. */
const STATEMENT_TIMEOUT_MS = 10 * 60_000;
/** For a database that hangs and does not count its own time any more. */
const ANSWER_TIMEOUT_MS = STATEMENT_TIMEOUT_MS + 5_000;
const MIGRATIONS_FOLDER = fileURLToPath(new URL('../../migrations', import.meta.url));

export interface MigrationOptions {
  /** Of the owner of the database: the role of the server may not change the structure. */
  readonly databaseUrl: string;
  /** The server logs in with it. */
  readonly serverPassword: string;
}

/**
 * Brings the structure of the database up to date and gives the role of the server its password. Applied migrations are
 * skipped, so it is safe to repeat.
 */
export async function applyMigrations({ databaseUrl, serverPassword }: MigrationOptions): Promise<void> {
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
    // Not a migration: the password belongs to this installation. `alter role` takes no parameters, but a verifier has
    // neither quotes nor the password in it.
    await client.query(`alter role ${SERVER_ROLE} password '${createScramVerifier(serverPassword)}'`);
  } finally {
    await client.end();
  }
}
