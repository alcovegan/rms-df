/**
 * Script: calculate the stock and the costs of what was sold again, "pnpm stock:recalculate".
 *
 * Created: 2026-12-24
 * Last updated: 2026-12-30
 * Status: active
 *
 * Purpose: throws all calculated balances, the kept states of the warehouses, what the stock counts have found and the costs
 *   of the shifts away and makes them anew.
 * Context: documents and shifts are the source of truth, everything else only follows from them (docs/adr/0005). Of a
 *   corrected document or shift the last version counts, a cooking passes the money of its ingredients on to the
 *   preparation, and a sale takes what the recipe of the dish says.
 * Why this exists: it proves that nothing but them is needed, and it repairs the numbers if they are ever spoiled.
 * When to use: when the balances or costs look wrong, after a change of the calculation, after a restored backup, after
 *   somebody has changed documents or shifts in the database by hand.
 * When not to use: to correct a mistake in a document. The same documents give the same balances.
 * Inputs: DATABASE_HOST, DATABASE_PORT and DATABASE_OWNER_PASSWORD from the environment or .env.
 * Outputs: two lines: how many balances and how many shifts there are, and how many of them differed before. Exit code 0,
 *   or 1 after a failure.
 * Side effects: writes to the tables `rms.stock_balances`, `rms.stock_states`, `rms.stock_count_differences`,
 *   `rms.costed_sales` and `rms.shift_costs`. Documents and shifts are only read.
 * Safety: the system may go on working. A document waits until the balances of its warehouse are ready.
 * Idempotency: safe to repeat, the result is the same to the last digit.
 * Resume: not needed. Every warehouse is written whole or not at all, after an interruption just start again.
 *
 * Usage:
 *   pnpm stock:recalculate
 *
 * Related: apps/server/src/sales/recalculation.ts, scripts/README.md
 */
import { recalculateStock } from '../apps/server/src/sales/recalculation.ts';
import { messageOf } from './messages.ts';
import { loadEnvironmentFile, readDevSettings } from './settings.ts';

try {
  loadEnvironmentFile();
  const { balances, differed, shifts, shiftsDiffered } = await recalculateStock(readDevSettings(process.env).databaseUrl);
  console.log(`Остатки рассчитаны из документов заново: ${balances}. До этого расходились с документами: ${differed}.`);
  console.log(`Себестоимость смен рассчитана заново: ${shifts}. До этого расходилась: ${shiftsDiffered}.`);
} catch (error) {
  console.error(`Ошибка: ${messageOf(error)}`);
  process.exitCode = 1;
}
