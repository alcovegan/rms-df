import { exactSum } from './exact-stock.js';
import { CHICKEN, FULL as MORNING, LONG_ITEM, morningOfOne, S5 } from './prepared-morning.js';
import { LONG_USER } from './prepared-purchases.js';
import type { Shortages, ShownShortage, WarehouseShortages } from './shortages-api.js';
import { SHORTAGE_REVIEWED } from './stock-api.js';

/**
 * Answers of the server that are put together by the scenario: seven shortages in three warehouses on 26 December, and
 * everything that the page can say about one of them.
 */
const id = (number: number) => `01990000-0000-7000-8000-0000000011${number}`;

/** 15:00 in Moscow. The browser has to live at this moment, otherwise the year of a day would depend on when somebody runs the scenarios. */
export const NOW = '2026-12-26T12:00:00.000Z';
const COUNTED_AT = '2026-12-26T09:20:00.000Z';
export const ANNA = 'Анна Волкова';
export const OLGA = 'Ольга Соколова';

export const PIZZA_WAREHOUSE = 'Склад пиццы на Речной';
export const PIZZA_VENUE = 'Пицца на Речной';
export const SUSHI_WAREHOUSE = 'Склад суши';
export const SUSHI_VENUE = 'Суши на Речной';
export const COMMON_WAREHOUSE = 'Общий склад группы';
const COUNTS = { pizza: id(11), sushi: id(12), common: id(13) } as const;

function shortage(countId: string, number: number, name: string, unit: string, quantity: string, cost: string, changes: Partial<ShownShortage> = {}): ShownShortage {
  return {
    countId,
    stockItemId: id(number),
    name,
    unit,
    kind: 'goods',
    quantity,
    cost,
    countedAt: COUNTED_AT,
    userName: ANNA,
    since: { at: '2026-12-12T18:00:00.000Z', isFirst: false },
    previousSurplus: null,
    reviewedBefore: null,
    ...changes,
  };
}

/** Counted 28 kg too much two weeks before: most likely somebody has typed 32 instead of 3.2 then. */
export const FLOUR = shortage(COUNTS.pizza, 21, 'Мука пшеничная', 'kg', '28.8', '1036.8', { previousSurplus: { quantity: '28', at: '2026-12-12T18:00:00.000Z' } });
/** Reviewed at 0.8 kg, and then something came late. */
export const SAUCE = shortage(COUNTS.pizza, 22, 'Соус «Цезарь»', 'kg', '1.8', '540', {
  kind: 'preparation',
  since: { at: '2026-12-26T05:00:00.000Z', isFirst: false },
  reviewedBefore: { quantity: '0.8', userName: OLGA, at: '2026-12-26T10:15:00.000Z' },
});
export const CHICKEN_SHORTAGE = shortage(COUNTS.pizza, 23, CHICKEN, 'kg', '0.8', '282.4827586207');
export const EGGS = shortage(COUNTS.pizza, 24, 'Яйцо', 'piece', '12', '144');
/** Nobody has counted it before. */
export const OIL = shortage(COUNTS.sushi, 25, LONG_ITEM, 'l', '1.25', '812.5', { since: { at: '2026-12-01T07:00:00.000Z', isFirst: true }, userName: LONG_USER });
export const SAFFRON = shortage(COUNTS.sushi, 26, 'Шафран', 'kg', '0.0004', '0.0036');
export const NAPKINS = shortage(COUNTS.common, 27, 'Салфетки', 'piece', '100', '30');

const warehouse = (number: number, warehouseName: string, venueName: string | null, cost: string, items: readonly ShownShortage[]): WarehouseShortages => ({ warehouseId: id(number), warehouseName, venueName, cost, items });

/** Came for nothing, so nothing is lost but the thing itself. */
export const FREE = shortage(COUNTS.common, 28, 'Пробники соуса', 'piece', '3', '0');

/** 1036.8 + 540 + 282.4827586207 + 144 + 812.5 + 0.0036 + 30 */
export const SEVEN: Shortages = {
  cost: '2845.7863586207',
  lastCountAt: COUNTED_AT,
  warehouses: [
    warehouse(31, PIZZA_WAREHOUSE, PIZZA_VENUE, '2003.2827586207', [FLOUR, SAUCE, CHICKEN_SHORTAGE, EGGS]),
    warehouse(32, SUSHI_WAREHOUSE, SUSHI_VENUE, '812.5036', [OIL, SAFFRON]),
    warehouse(33, COMMON_WAREHOUSE, null, '30', [NAPKINS]),
  ],
};
/** Only these are missing, all of them in one warehouse. */
export function only(...items: readonly ShownShortage[]): Shortages {
  const cost = exactSum(items.map((one) => one.cost));
  return { cost, lastCountAt: COUNTED_AT, warehouses: [warehouse(31, PIZZA_WAREHOUSE, PIZZA_VENUE, cost, items)] };
}

/** One more than goes at once, a rouble each. */
export const TOO_MANY = only(...Array.from({ length: 201 }, (_item, index) => ({ ...EGGS, stockItemId: `01990000-0000-7000-8000-000000011${String(index).padStart(3, '0')}`, name: `Специя ${String(index + 1).padStart(3, '0')}, пакет`, quantity: '3', cost: '1' })));

/** S59: nobody has counted the chicken since the opening balance. */
export const OF_S59 = only({ ...CHICKEN_SHORTAGE, since: { at: '2026-11-15T07:00:00.000Z', isFirst: true } });
export const NOTHING_OPEN: Shortages = { cost: '0', lastCountAt: COUNTED_AT, warehouses: [] };
export const NEVER_COUNTED: Shortages = { cost: '0', lastCountAt: null, warehouses: [] };

/** Long names and the largest sums that fit into a line of a phone. */
export const LARGE: Shortages = {
  cost: '99999999.99',
  lastCountAt: COUNTED_AT,
  warehouses: [
    warehouse(31, 'Склад семейного кафе в торговом центре «Приозёрский», второй этаж у эскалатора', 'Семейное кафе «Лукошко» в торговом центре «Приозёрский», второй этаж у эскалатора', '99999999.99', [
      { ...OIL, countId: COUNTS.pizza, quantity: '123456.789', cost: '99990000', previousSurplus: { quantity: '999999.999', at: '2026-12-12T18:00:00.000Z' }, reviewedBefore: { quantity: '123455.123', userName: LONG_USER, at: '2026-12-26T10:15:00.000Z' } },
      { ...CHICKEN_SHORTAGE, cost: '9999.99' },
    ]),
  ],
};

/** The page sends no id of its own here, so any answer will do. */
export const JOURNAL = {
  hasOlder: false,
  entries: [
    {
      id: id(41),
      at: '2026-12-26T10:15:00.000Z',
      userName: OLGA,
      action: SHORTAGE_REVIEWED,
      lines: [CHICKEN_SHORTAGE, OIL].map(({ stockItemId, name, unit, quantity, cost, countedAt }, index) => ({ stockItemId, name, unit, quantity, cost, countedAt, warehouseName: index === 0 ? PIZZA_WAREHOUSE : SUSHI_WAREHOUSE })),
    },
  ],
};

/** S5 with S59: 34.66 ₽ too much for the dishes, and 282.48 ₽ of chicken are missing. */
export const BOTH_LOSSES = { ...MORNING, '/api/morning': morningOfOne(S5), '/api/shortages': OF_S59 };
/** Every address that these pages ask answers something. */
export const FULL = { ...MORNING, '/api/shortages': SEVEN, '/api/audit-log': JOURNAL };
