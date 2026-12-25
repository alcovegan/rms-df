/**
 * Script: sell a dish at the training till right now, "pnpm till:sell 10".
 *
 * Created: 2026-12-25
 * Status: active
 *
 * Purpose: one more receipt in the open shift of today. If there is none, the till opens one.
 * Why this exists: a person wants to see how RMS counts revenue, cost and food cost without writing a request by hand.
 * When to use: while "pnpm dev" is running with its training till.
 * When not to use: with a till of your own (TILL_URL). RMS does not look at the training till then, so the script refuses.
 * Inputs: how many portions; the code of a dish, by default 00012, «Салат «Цезарь»»; TRAINING_TILL_PORT, WEB_PORT and
 *   TILL_URL from the environment or .env.
 * Outputs: what has been sold, for how much and where to look; exit code 0, or 1 with the reason in words.
 * Side effects: a receipt in the memory of the training till. RMS takes it into its database within 15 seconds.
 * Safety: never touches a real till. Nothing is sold if anything is wrong with the command.
 * Idempotency: none, every run is one more sale.
 *
 * Usage:
 *   pnpm till:sell 10
 *   pnpm till:sell 2 00027
 *
 * Related: apps/training-till/README.md, scripts/till-close.ts, scripts/README.md
 */
import { messageOf } from './messages.ts';
import { askTrainingTill, readField, shiftsPageUrl } from './training-till.ts';

const USUAL_CODE = '00012';
const MOST_PORTIONS = 1_000;
const HTTP_OK = 200;

const money = new Intl.NumberFormat('ru-RU', { style: 'currency', currency: 'RUB', maximumFractionDigits: 0 });

interface Dish {
  readonly code: string;
  readonly name: string;
  readonly price: number;
}

function isDish(value: unknown): value is Dish {
  return typeof readField(value, 'code') === 'string' && typeof readField(value, 'name') === 'string' && typeof readField(value, 'price') === 'number';
}

function readCount(text: string | undefined): number {
  const count = /^\d+$/.test(text ?? '') ? Number(text) : 0;
  if (count >= 1 && count <= MOST_PORTIONS) return count;
  throw new Error(`укажите, сколько порций продать: целое число от 1 до ${MOST_PORTIONS}. Например, pnpm till:sell 10.`);
}

async function readMenu(): Promise<Dish[]> {
  const dishes = readField((await askTrainingTill('GET', '/training/menu')).body, 'dishes');
  if (!Array.isArray(dishes) || !dishes.every(isDish)) throw new Error('касса ответила не то, что ждали. Перезапустите систему: pnpm dev.');
  return dishes;
}

async function sell(countText: string | undefined, code = USUAL_CODE): Promise<void> {
  const count = readCount(countText);
  const menu = await readMenu();
  const dish = menu.find((one) => one.code === code);
  if (!dish) {
    const known = menu.map((one) => `  ${one.code} — ${one.name}`).join('\n');
    throw new Error(`в кассе нет блюда с кодом ${code}. Выберите код из списка:\n${known}`);
  }
  const sum = dish.price * count;
  const { status, body } = await askTrainingTill('POST', '/training/sales', {
    dishCode: dish.code,
    dishName: dish.name,
    quantity: String(count),
    sum: String(sum),
  });
  if (status !== HTTP_OK) throw new Error('касса не приняла продажу. Перезапустите систему: pnpm dev.');
  console.log(`Продано: ${dish.name}, порций — ${count}, на ${money.format(sum)}. Смена ${String(readField(body, 'shift', 'number'))}.`);
  console.log(`RMS узнает об этом при следующем опросе кассы, обычно за 15 секунд. Страница «Смены»: ${shiftsPageUrl()}`);
}

try {
  await sell(process.argv[2], process.argv[3]);
} catch (error) {
  console.error(`Ошибка: ${messageOf(error)}`);
  process.exitCode = 1;
}
