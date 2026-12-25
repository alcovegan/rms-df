/**
 * Script: calculate the balances of the stock from the documents again, "pnpm stock:recalculate".
 *
 * Created: 2026-12-24
 * Last updated: 2026-12-25
 * Status: active
 *
 * Purpose: throws all calculated balances and the kept states of the warehouses away and makes them anew.
 * Context: documents are the source of truth, balances only follow from them (docs/adr/0005). Of a corrected document
 *   the last version counts, and a cooking passes the money of its ingredients on to the preparation.
 * Why this exists: it proves that nothing but the documents is needed, and it repairs balances if they are ever spoiled.
 * When to use: when the balances look wrong, after a change of the calculation, after a restored backup, after somebody
 *   has changed documents in the database by hand.
 * When not to use: to correct a mistake in a document. The same documents give the same balances.
 * Inputs: DATABASE_PORT from the environment or .env.
 * Outputs: one line: how many balances there are and how many of them differed before. Exit code 0, or 1 after a failure.
 * Side effects: writes to the tables `rms.stock_balances` and `rms.stock_states`. The documents are only read.
 * Safety: the system may go on working. A document waits until the balances of its warehouse are ready.
 * Idempotency: safe to repeat, the result is the same to the last digit.
 * Resume: not needed. Every warehouse is written whole or not at all, after an interruption just start again.
 *
 * Usage:
 *   pnpm stock:recalculate
 *
 * Related: apps/server/src/stock/recalculation.ts, scripts/README.md
 */
import { recalculateStock } from '../apps/server/src/stock/recalculation.ts';
import { messageOf } from './messages.ts';
import { loadEnvironmentFile, readDevSettings } from './settings.ts';

try {
  loadEnvironmentFile();
  const { balances, differed } = await recalculateStock(readDevSettings(process.env).databaseUrl);
  console.log(`Остатки рассчитаны из документов заново: ${balances}. До этого расходились с документами: ${differed}.`);
} catch (error) {
  console.error(`Ошибка: ${messageOf(error)}`);
  process.exitCode = 1;
}
