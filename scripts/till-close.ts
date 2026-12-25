/**
 * Script: close the open shift of the training till, "pnpm till:close".
 *
 * Created: 2026-12-25
 * Status: active
 *
 * Purpose: ends the shift that "pnpm till:sell" has opened today.
 * Why this exists: a closed shift behaves differently. Everything the till changes in it later is a correction.
 * When to use: after "pnpm till:sell", while "pnpm dev" is running.
 * When not to use: with a till of your own (TILL_URL). RMS does not look at the training till then, so the script refuses.
 * Inputs: TRAINING_TILL_PORT, WEB_PORT and TILL_URL from the environment or .env.
 * Outputs: which shift has been closed and where to look; exit code 0, or 1 with the reason in words.
 * Side effects: the shift in the memory of the training till is closed. The next sale opens another one.
 * Safety: never touches a real till, sells nothing.
 * Idempotency: a second run finds no open shift, says so and changes nothing.
 *
 * Usage:
 *   pnpm till:close
 *
 * Related: apps/training-till/README.md, scripts/till-sell.ts, scripts/README.md
 */
import { messageOf } from './messages.ts';
import { askTrainingTill, readField, shiftsPageUrl } from './training-till.ts';

const HTTP_CONFLICT = 409;
const HTTP_OK = 200;

try {
  const { status, body } = await askTrainingTill('POST', '/training/close-shift');
  if (status === HTTP_CONFLICT) throw new Error('в кассе нет открытой смены за сегодня, закрывать нечего. Откройте её продажей: pnpm till:sell 10.');
  if (status !== HTTP_OK) throw new Error('касса не закрыла смену. Перезапустите систему: pnpm dev.');
  console.log(`Смена ${String(readField(body, 'shift', 'number'))} закрыта. Страница «Смены»: ${shiftsPageUrl()}`);
} catch (error) {
  console.error(`Ошибка: ${messageOf(error)}`);
  process.exitCode = 1;
}
