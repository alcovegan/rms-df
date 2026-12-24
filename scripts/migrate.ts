/**
 * Script: apply migrations to the running database, "pnpm db:migrate".
 *
 * Created: 2026-12-24
 * Status: active
 *
 * Purpose: brings the structure of the database up to date with apps/server/migrations.
 * When to use: after `pnpm db:generate` while the system is running. "pnpm dev" calls it at every start.
 * When not to use: on a database with real data without a backup.
 * Inputs: DATABASE_PORT from the environment or .env, files in apps/server/migrations.
 * Side effects: changes the structure of the database, writes to its journal `drizzle.__drizzle_migrations`.
 * Safety: every migration runs in a transaction. There is no way back except for a new migration.
 * Idempotency: safe to repeat, applied migrations are skipped.
 *
 * Usage:
 *   pnpm db:migrate
 *
 * Related: docs/conventions.md, scripts/README.md
 */
import { applyMigrations } from '../apps/server/src/database/migrations.ts';
import { messageOf } from './messages.ts';
import { loadEnvironmentFile, readDevSettings } from './settings.ts';

try {
  loadEnvironmentFile();
  const { databaseUrl } = readDevSettings(process.env);
  await applyMigrations(databaseUrl);
  console.log('Структура базы обновлена.');
} catch (error) {
  console.error(`Ошибка: ${messageOf(error)}`);
  process.exitCode = 1;
}
