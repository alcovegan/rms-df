import { take } from './kitchen-api.js';
import { type Shop, test as base, type TradeDish } from './sales-system.js';
import type { StatusAnswer } from './status-api.js';
import type { StockItem } from './stock-api.js';
import { CountsApi } from './stock-counts-api.js';

export { expect } from '@playwright/test';

export interface CountsFixtures {
  readonly counts: CountsApi;
}

/** What scenarios of ticket 09 do with the running system. Most of them count in a `Shop` with a till of its own. */
export const test = base.extend<CountsFixtures>({
  counts: async ({ stock }, use) => {
    await use(new CountsApi(stock.api));
  },
});

/** Status and body: a refusal is compared as a whole, so nothing else can be in it. */
export function said({ status, body }: StatusAnswer): { status: number; body: unknown } {
  return { status, body };
}

export function refusal(status: number, error: string): { status: number; body: unknown } {
  return { status, body: { error } };
}

export const WRONG = refusal(400, 'invalid_request');
export const USER_UNKNOWN = refusal(401, 'user_unknown');
export const NOT_FOUND = refusal(404, 'not_found');
export const NO_OPENING_BALANCE = refusal(409, 'no_opening_balance');
export const RECORDED_DIFFERENTLY = refusal(409, 'recorded_differently');

/** The moments of S4, in minutes ago. */
export const S4 = { opening: 300, delivery: 240, sales: 120, count: 10 } as const;

export interface FourKilograms {
  readonly chicken: StockItem;
  readonly dish: TradeDish;
  /** The id of the delivery of 9.5 kg at 360. */
  readonly delivery: string;
  /** The number of the shift that has sold 70 portions. */
  readonly shift: number;
}

/** The books of S4: 5 kg at 340 and 9.5 kg at 360, and 70 portions of 0.15 kg are sold. 4 kg are left for 1412.4137931034. */
export async function fourKilograms(shop: Shop): Promise<FourKilograms> {
  const chicken = await shop.goods();
  const dish = await shop.dish([take(chicken, '0.15')]);
  await shop.open([[chicken, '5', '340']], S4.opening);
  const delivery = await shop.receive([[chicken, '9.5', '360']], S4.delivery);
  const { number } = await shop.sell(shop.shift([shop.receipt(S4.sales, shop.line(dish, '70'))]));
  return { chicken, dish, delivery, shift: number };
}
