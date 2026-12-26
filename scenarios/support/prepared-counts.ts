import type { ExactDifference } from './exact-stock.js';
import { FULL as PURCHASES, LONG_ITEM, LONG_USER, WAREHOUSE_NAME, WITHOUT_GROUP as NO_GROUP } from './prepared-purchases.js';
import type { ShownCount, ShownCountLine } from './stock-counts-api.js';

export { LONG_ITEM, LONG_USER, WAREHOUSE_NAME } from './prepared-purchases.js';

/**
 * Answers of the server that are put together by the scenario: long names, large numbers and every kind of difference at
 * once. The same ones are used for the states of the pages and for wide windows.
 */
const id = (number: number) => `01990000-0000-7000-8000-0000000009${number}`;

export const WAREHOUSE_ID = '019b7000-0000-7000-8000-000000000401';
export const FULL_COUNT_ID = id(11);
export const CHANGED_COUNT_ID = id(12);
export const AGREED_COUNT_ID = id(13);
export const LACKING_SAUCE_ID = id(14);

const MEAT = { stockItemId: id(21), name: LONG_ITEM, unit: 'kg', kind: 'goods' };
const EGG = { stockItemId: id(22), name: 'Яйцо', unit: 'piece', kind: 'goods' };
const OIL = { stockItemId: id(23), name: 'Масло оливковое', unit: 'l', kind: 'goods' };
const SAUCE = { stockItemId: id(24), name: 'Соус «Цезарь»', unit: 'kg', kind: 'preparation' };
const SAFFRON = { stockItemId: id(25), name: 'Шафран', unit: 'kg', kind: 'goods' };
const FLOUR = { stockItemId: id(26), name: 'Мука', unit: 'kg', kind: 'goods' };
const SALT = { stockItemId: id(27), name: 'Соль', unit: 'kg', kind: 'goods' };
export const SHEET_ITEMS = [FLOUR, OIL, SALT, SAUCE, MEAT, SAFFRON, EGG];

/** One more than goes at once. */
export const LARGE_SHEET = Array.from({ length: 201 }, (_, index) => {
  const number = String(index + 1).padStart(3, '0');
  return { stockItemId: `01990000-0000-7000-8000-000000001${number}`, name: `Специя ${number}, пакет`, unit: 'piece', kind: 'goods' };
});

const SHEET = `/api/warehouses/${WAREHOUSE_ID}/count-sheet`;

type Item = typeof MEAT;
function line(lineNumber: number, item: Item, counted: string, figures: readonly [string, string, string], first = figures): ShownCountLine {
  const read = ([bookQuantity, quantityDifference, costDifference]: readonly [string, string, string]): ExactDifference => ({ bookQuantity, quantityDifference, costDifference });
  return { lineNumber, ...item, counted, ...read(figures), atRecording: read(first) };
}

/**
 * Not in the order in which a person wants to see them: agreed, more, less, more than was sold away, less than a gram and
 * less than a kopeck.
 */
export const FULL_COUNT: ShownCount = {
  id: FULL_COUNT_ID,
  warehouseId: WAREHOUSE_ID,
  warehouseName: WAREHOUSE_NAME,
  happenedAt: '2026-12-25T07:42:00.000Z',
  userName: LONG_USER,
  lines: [
    line(1, FLOUR, '25', ['25', '0', '0']),
    line(2, EGG, '1234', ['1200', '34', '408']),
    line(3, MEAT, '3.2', ['4', '-0.8', '-282.4827586207']),
    line(4, OIL, '1.5', ['-2', '3.5', '875.5']),
    line(5, SAFFRON, '0.001', ['0.0014', '-0.0004', '-0.0036']),
    line(6, SAUCE, '0', ['999999.999', '-999999.999', '-299999999.7']),
  ],
  // 282.4827586207 + 0.0036 + 299999999.7, and 408 + 875.5
  shortageCost: '300000282.1863586207',
  surplusCost: '1283.5',
};

/** A delivery of the oil was recorded later, and a sale of eggs. The salt is as it was. */
export const CHANGED_COUNT: ShownCount = {
  ...FULL_COUNT,
  id: CHANGED_COUNT_ID,
  lines: [line(1, SALT, '2', ['2.5', '-0.5', '-10']), line(2, OIL, '1.5', ['3', '-1.5', '-375'], ['-2', '3.5', '875.5']), line(3, EGG, '30', ['30', '0', '0'], ['40', '-10', '-120'])],
  shortageCost: '385',
  surplusCost: '0',
};

export const AGREED_COUNT: ShownCount = { ...FULL_COUNT, id: AGREED_COUNT_ID, lines: [line(1, FLOUR, '25', ['25', '0', '0'])], shortageCost: '0', surplusCost: '0' };

/** Only a preparation is below zero: nobody can receive it. */
export const LACKING_SAUCE: ShownCount = {
  ...FULL_COUNT,
  id: LACKING_SAUCE_ID,
  lines: [line(1, SAUCE, '1', ['-0.5', '1.5', '450']), line(2, FLOUR, '25', ['25', '0', '0'])],
  shortageCost: '0',
  surplusCost: '450',
};

/** What the server says right after a count of everything in `FULL_COUNT`, by name. */
const recorded = ({ id: countId, lines }: ShownCount) => ({
  id: countId,
  items: lines.map(({ stockItemId, name, unit, kind, counted, bookQuantity, quantityDifference, costDifference }) => ({
    stockItemId,
    name,
    unit,
    kind,
    quantity: counted,
    cost: '1',
    averagePrice: counted === '0' ? null : '1.00',
    bookQuantity,
    quantityDifference,
    costDifference,
  })),
});
export const RECORDED = recorded(FULL_COUNT);
export const RECORDED_SAUCE = recorded(LACKING_SAUCE);

const entry = (number: number, action: string, more: object) => ({ id: id(number), at: `2026-12-24T09:${number}:00.000Z`, userName: 'Анна Волкова', action, ...more });
export const JOURNAL = {
  hasOlder: false,
  entries: [
    entry(59, 'stock_count_recorded', {
      documentId: FULL_COUNT_ID,
      happenedAt: '2026-12-24T09:58:00.000Z',
      warehouseName: WAREHOUSE_NAME,
      lines: FULL_COUNT.lines.map(({ name, unit, counted, bookQuantity, quantityDifference, costDifference }) => ({ name, unit, quantity: counted, bookQuantity, quantityDifference, costDifference })),
    }),
    ...PURCHASES['/api/audit-log'].entries,
  ],
};

/** Every address of this ticket answers something. The sheet has an address of its own among those of the warehouse. */
export const FULL = {
  ...PURCHASES,
  [SHEET]: { items: SHEET_ITEMS },
  [`/api/stock-counts/${FULL_COUNT_ID}`]: FULL_COUNT,
  [`/api/stock-counts/${CHANGED_COUNT_ID}`]: CHANGED_COUNT,
  [`/api/stock-counts/${AGREED_COUNT_ID}`]: AGREED_COUNT,
  [`/api/stock-counts/${LACKING_SAUCE_ID}`]: LACKING_SAUCE,
  // The page may show what it has just recorded from the answer, or ask for it by the id that it has made.
  '/api/stock-counts/*': FULL_COUNT,
  '/api/audit-log': JOURNAL,
};
export const EMPTY_SHEET = { ...FULL, [SHEET]: { items: [] } };
export const WITHOUT_GROUP = { ...NO_GROUP };
