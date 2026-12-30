/**
 * Script: apply migrations to the running database, "pnpm db:migrate".
 *
 * Created: 2026-12-24
 * Last updated: 2026-12-30
 * Status: active
 *
 * Purpose: brings the structure of the database up to date with apps/server/migrations and gives the role of the server
 *   (`rms_app`) its password.
 * When to use: after `pnpm db:generate` while the system is running. "pnpm dev" calls it at every start, and staging does before
 *   every start of a version.
 * When not to use: on a database with real data without a backup.
 * Inputs: DATABASE_HOST, DATABASE_PORT, DATABASE_OWNER_PASSWORD and DATABASE_APP_PASSWORD from the environment or .env,
 *   files in apps/server/migrations.
 * Side effects: changes the structure of the database, writes to its journal `drizzle.__drizzle_migrations`. A running
 *   server that was started with another password cannot open new connections any more.
 * Safety: works as the owner of the database, the password is never printed. Every migration runs in a transaction. There is no way back except for a new migration.
 * Idempotency: safe to repeat, applied migrations are skipped.
 *
 * Usage:
 *   pnpm db:migrate
 *
 * Related: docs/conventions.md, scripts/README.md
 */
import { applyMigrations } from '../apps/server/src/database/migrations.ts';
import { messageOf } from './messages.ts';
import { readServerPassword } from './server-database.ts';
import { loadEnvironmentFile, readDevSettings } from './settings.ts';

try {
  loadEnvironmentFile();
  const { databaseUrl } = readDevSettings(process.env);
  await applyMigrations({ databaseUrl, serverPassword: readServerPassword(process.env) });
  console.log('Структура базы обновлена.');
} catch (error) {
  const cause = error instanceof Error ? error.cause : undefined;
  // A failed migration names only itself. The reason of PostgreSQL is what helps, so it comes first.
  console.error(`Ошибка: ${messageOf(cause ?? error)}`);
  if (cause !== undefined) console.error(messageOf(error));
  process.exitCode = 1;
}
