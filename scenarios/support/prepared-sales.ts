import type { ShiftDetails } from './sales-api.js';
import type { ShiftsReport } from './shifts-api.js';

/**
 * Answers of the server that are put together by the scenario: long names, large numbers and every state of a cost at
 * once. The same ones are used for the states of the pages and for wide windows.
 */
const id = (number: number) => `01990000-0000-7000-8000-0000000008${number}`;

export const LONG_DISH = 'Салат «Цезарь» с куриным филе, пармезаном и перепелиными яйцами, большая порция на компанию';
export const LONG_POINT = 'Касса на Речной у главного входа в торговый центр «Приозёрский»';
const WAREHOUSE_NAME = 'Склад пиццы на Речной';
export const FULL_SHIFT_ID = id(11);
export const OPEN_SHIFT_ID = id(12);

type AnsweredShift = ShiftDetails & { readonly openedAt: string };

export const FULL_SHIFT: AnsweredShift = {
  id: FULL_SHIFT_ID,
  number: 241,
  accountingDay: '2026-12-22',
  openedAt: '2026-12-22T07:00:00.000Z',
  closedAt: '2026-12-22T20:15:00.000Z',
  receiptCount: 112,
  total: '84100',
  costing: { state: 'calculated', cost: '11605.8', foodCost: '13.8', revenueWithoutCost: '39500.5' },
  pointOfSale: { name: LONG_POINT, warehouseName: WAREHOUSE_NAME },
  dishes: [
    { dishCode: '1', dishName: LONG_DISH, dish: { id: id(31), name: LONG_DISH }, quantity: '99', sum: '44599.5', cost: '11605.8', foodCost: '26', problem: null },
    { dishCode: '2', dishName: 'Борщ из кассы', dish: null, quantity: '10', sum: '20000', cost: null, foodCost: null, problem: 'unmatched' },
    { dishCode: '3', dishName: 'Паста карбонара', dish: { id: id(33), name: 'Паста карбонара' }, quantity: '7', sum: '10000.5', cost: null, foodCost: null, problem: 'no_recipe' },
    { dishCode: '4', dishName: 'Чизкейк', dish: { id: id(34), name: 'Чизкейк' }, quantity: '6', sum: '6000', cost: null, foodCost: null, problem: 'no_warehouse' },
    { dishCode: '5', dishName: 'Стейк рибай', dish: { id: id(35), name: 'Стейк рибай' }, quantity: '0.35', sum: '3500', cost: null, foodCost: null, problem: 'no_price_yet' },
  ],
  taken: [
    { stockItemId: id(41), name: 'Куриное филе охлаждённое, фермерское хозяйство «Приозёрское», лоток', unit: 'kg', kind: 'goods', quantity: '1234.5678999999', cost: '11595.7999' },
    { stockItemId: id(42), name: 'Шафран', unit: 'kg', kind: 'goods', quantity: '0.0004', cost: '10.0001' },
  ],
  versions: [
    { version: 3, loadedAt: '2026-12-23T09:15:00.000Z', receiptCount: 112, total: '84100' },
    { version: 2, loadedAt: '2026-12-23T06:42:00.000Z', receiptCount: 113, total: '84500' },
    { version: 1, loadedAt: '2026-12-22T20:16:00.000Z', receiptCount: 111, total: '83900' },
  ],
};

export const OPEN_SHIFT: AnsweredShift = {
  ...FULL_SHIFT,
  id: OPEN_SHIFT_ID,
  number: 242,
  accountingDay: '2026-12-23',
  openedAt: '2026-12-23T07:00:00.000Z',
  closedAt: null,
  receiptCount: 47,
  total: '4500',
  costing: { state: 'calculated', cost: '620', foodCost: '12', revenueWithoutCost: '0' },
  dishes: [{ dishCode: '1', dishName: 'Салат «Цезарь»', dish: { id: id(31), name: 'Салат «Цезарь»' }, quantity: '10', sum: '4500', cost: '620', foodCost: '12', problem: null }],
  taken: [{ stockItemId: id(41), name: 'Куриное филе', unit: 'kg', kind: 'goods', quantity: '1.5', cost: '620' }],
  versions: [{ version: 1, loadedAt: '2026-12-23T11:00:00.000Z', receiptCount: 47, total: '4500' }],
};

/** The numbers of the last version are not there yet. */
export const CALCULATING_SHIFT: AnsweredShift = {
  ...OPEN_SHIFT,
  costing: { state: 'calculating', cost: null, foodCost: null, revenueWithoutCost: '0' },
  dishes: OPEN_SHIFT.dishes.map((dish) => ({ ...dish, cost: null, foodCost: null })),
  taken: [],
};

/** Nobody has counted anything yet. */
export const UNKNOWN_COST_SHIFT: AnsweredShift = {
  ...OPEN_SHIFT,
  costing: { state: 'calculated', cost: null, foodCost: null, revenueWithoutCost: '4500' },
  dishes: OPEN_SHIFT.dishes.map((dish) => ({ ...dish, cost: null, foodCost: null, problem: 'no_price_yet' })),
  taken: [],
};

export const EMPTY_SHIFT: AnsweredShift = {
  ...OPEN_SHIFT,
  accountingDay: null,
  receiptCount: 0,
  total: '0',
  costing: { state: 'calculated', cost: null, foodCost: null, revenueWithoutCost: '0' },
  dishes: [],
  taken: [],
  versions: [{ version: 1, loadedAt: '2026-12-23T11:00:00.000Z', receiptCount: 0, total: '0' }],
};

export function listOf(...shifts: readonly AnsweredShift[]): ShiftsReport & { readonly shifts: readonly object[] } {
  const now = Date.now();
  return {
    exchange: { state: 'ok', lastSuccessAt: new Date(now - 5_000).toISOString(), nextAttemptAt: new Date(now + 10_000).toISOString() },
    shifts: shifts.map(({ pointOfSale: _point, dishes: _dishes, taken: _taken, versions: _versions, ...shift }) => shift),
  };
}

const ingredient = (number: number, name: string, unit: string, quantity: string, kind = 'goods') => ({ stockItemId: id(number), name, unit, kind, quantity });
const recipe = (number: number, validFrom: string, output: string, quantity: string) => ({
  id: id(number),
  validFrom,
  output,
  userName: 'Константин Константинопольский',
  recordedAt: '2026-01-01T00:00:00.000Z',
  ingredients: [ingredient(41, 'Куриное филе охлаждённое, фермерское хозяйство «Приозёрское», лоток', 'kg', quantity), ingredient(43, 'Соус «Цезарь»', 'kg', '0.03', 'preparation')],
});
export const DISHES = {
  today: '2026-12-25',
  dishes: [
    { id: id(33), name: 'Паста карбонара', brandName: 'Лукошко Пицца', price: '520', recipes: [] },
    { id: id(31), name: LONG_DISH, brandName: 'Лукошко Пицца', price: '1450.5', recipes: [recipe(53, '2099-02-01', '1', '0.77'), recipe(52, '2026-11-20', '1', '0.15'), recipe(51, '2026-01-01', '4', '0.66')] },
    { id: id(36), name: 'Чай', brandName: 'Лукошко Кофе', price: null, recipes: [] },
  ],
};

export const PREPARATIONS = {
  today: '2026-12-25',
  preparations: [{ id: id(43), name: 'Соус «Цезарь»', unit: 'kg', recipes: [{ ...recipe(54, '2026-01-01', '2', '1.2'), ingredients: [ingredient(44, 'Масло оливковое', 'l', '1.2')] }] }],
};
export const LISTS = {
  '/api/users': { users: [{ id: id(61), name: 'Анна Волкова', position: 'управляющий' }] },
  '/api/warehouses': { warehouses: [{ id: '019b7000-0000-7000-8000-000000000401', name: WAREHOUSE_NAME, venueName: 'Пицца на Речной' }] },
  '/api/stock-items': {
    stockItems: [
      { id: id(41), name: 'Куриное филе охлаждённое, фермерское хозяйство «Приозёрское», лоток', unit: 'kg', kind: 'goods' },
      { id: id(43), name: 'Соус «Цезарь»', unit: 'kg', kind: 'preparation' },
      { id: id(44), name: 'Масло оливковое', unit: 'l', kind: 'goods' },
    ],
  },
};

/** One item far below zero, one a little, one all right and one with nothing left. */
export const STOCK_BELOW_ZERO = {
  items: [
    { stockItemId: id(41), name: 'Куриное филе охлаждённое, фермерское хозяйство «Приозёрское», лоток', unit: 'kg', kind: 'goods', quantity: '-12345.6789', cost: '-4359259.21959', averagePrice: '353.10' },
    { stockItemId: id(43), name: 'Соус «Цезарь»', unit: 'kg', kind: 'preparation', quantity: '-0.0004', cost: '-0.12', averagePrice: '300.00' },
    { stockItemId: id(44), name: 'Масло оливковое', unit: 'l', kind: 'goods', quantity: '2.5', cost: '625', averagePrice: '250.00' },
    { stockItemId: id(45), name: 'Яйцо', unit: 'piece', kind: 'goods', quantity: '0', cost: '0', averagePrice: null },
  ],
};

export const JOURNAL = {
  hasOlder: false,
  entries: [
    {
      id: id(71),
      at: '2026-12-23T09:15:00.000Z',
      userName: null,
      action: 'shift_corrected',
      shift: { id: FULL_SHIFT_ID, number: 241, accountingDay: '2026-12-22' },
      total: '84100',
      previousTotal: '84500',
      receiptCount: 112,
      previousReceiptCount: 113,
      lines: [],
    },
    {
      id: id(72),
      at: '2026-12-23T08:15:00.000Z',
      userName: 'Анна Волкова',
      action: 'recipe_recorded',
      dish: { name: LONG_DISH, portions: '4' },
      validFrom: '2026-11-20',
      lines: [{ name: 'Куриное филе', unit: 'kg', quantity: '0.6' }],
    },
    {
      id: id(73),
      at: '2026-12-23T07:15:00.000Z',
      userName: 'Анна Волкова',
      action: 'recipe_recorded',
      preparation: { name: 'Чесночное масло', unit: 'l', quantity: '3' },
      validFrom: '2026-02-01',
      lines: [{ name: 'Масло оливковое', unit: 'l', quantity: '4' }],
    },
  ],
};

/** Every address of this ticket answers something. */
export const FULL = {
  ...LISTS,
  '/api/shifts': listOf(OPEN_SHIFT, FULL_SHIFT),
  [`/api/shifts/${FULL_SHIFT_ID}`]: FULL_SHIFT,
  [`/api/shifts/${OPEN_SHIFT_ID}`]: OPEN_SHIFT,
  '/api/dishes': DISHES,
  '/api/preparations': PREPARATIONS,
  '/api/warehouses/*': STOCK_BELOW_ZERO,
  '/api/audit-log': JOURNAL,
};
