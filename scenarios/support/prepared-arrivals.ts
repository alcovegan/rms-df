import { type CountedItem, countedItemsAddress } from './counted-items-api.js';
import { FULL as PURCHASES, LONG_ITEM, WAREHOUSE_NAME } from './prepared-purchases.js';

export { LONG_ITEM, WAREHOUSE_NAME } from './prepared-purchases.js';

/**
 * Answers of the server that are put together by the scenario, for the hints of a receipt. The clock of the browser and
 * that of the server stand at the same moment: otherwise «сегодня» and «вчера» would depend on when somebody runs this.
 */
const id = (number: number) => `01990000-0000-7000-8000-0000000014${number}`;

/** 19:00 in Moscow, a Sunday. */
export const NOW = '2026-12-27T16:00:00.000Z';
export const USER = { id: id(61), name: 'Анна Волкова', position: 'управляющий' };
const WAREHOUSE = { id: '019b7000-0000-7000-8000-000000000401', name: WAREHOUSE_NAME };

export const CHICKEN = { id: id(21), name: 'Куриное филе', unit: 'kg', kind: 'goods' };
export const LONG = { id: id(22), name: LONG_ITEM, unit: 'kg', kind: 'goods' };
export const EGG = { id: id(23), name: 'Яйцо', unit: 'piece', kind: 'goods' };
export const FLOUR = { id: id(24), name: 'Мука', unit: 'kg', kind: 'goods' };
export const SALT = { id: id(25), name: 'Соль', unit: 'kg', kind: 'goods' };
type Item = typeof CHICKEN;

export function countedItem(item: Item, { openedAt = null, lastCountedAt = null }: Partial<CountedItem>): CountedItem {
  return { stockItemId: item.id, openedAt, lastCountedAt };
}

export const COUNTED_ITEMS = countedItemsAddress(WAREHOUSE);

/** Nothing was opened or counted, unless told otherwise. */
export function answersWith(...counted: readonly CountedItem[]): Record<string, unknown> {
  return {
    ...PURCHASES,
    '/api/users': { users: [USER] },
    '/api/stock-items': { stockItems: [CHICKEN, LONG, EGG, FLOUR, SALT] },
    '/api/clock': { now: NOW },
    '/api/purchase-orders': { orders: [] },
    [COUNTED_ITEMS]: { now: NOW, items: counted },
  };
}

interface Recorded {
  readonly item: Item;
  readonly quantity: string;
  readonly averagePrice?: string;
  /** Left out: as a server of before this ticket has written it down. */
  readonly countedAfter?: string | null;
}

/** The answer to a receipt. */
export function recordedWith(...rows: readonly Recorded[]): object {
  return {
    id: id(99),
    items: rows.map(({ item: { id: stockItemId, ...item }, quantity, averagePrice = '357.04', ...more }) => ({ stockItemId, ...item, quantity, cost: '4820', averagePrice, ...more })),
  };
}
