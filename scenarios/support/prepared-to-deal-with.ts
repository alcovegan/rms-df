import { CHICKEN, DAY, DEAR, DEAR_ID, FULL as MORNING, LONG_DISH, LONG_ITEM, NOTHING_TO_DEAL_WITH, THRIFTY, THRIFTY_ID } from './prepared-morning.js';
import { COMMON_WAREHOUSE, OLGA, PIZZA_VENUE, PIZZA_WAREHOUSE, SUSHI_VENUE, SUSHI_WAREHOUSE } from './prepared-shortages.js';
import { PRICE_RISE_REVIEWED } from './stock-api.js';
import type { ShownBelowZero, ShownRise, ShownUnknownDishes, ToDealWith, UnknownDish } from './to-deal-with-api.js';

/** Answers of the server that are put together by the scenario, for a browser that lives on 26 December 2026. */
const id = (number: number) => `01990000-0000-7000-8000-0000000015${number}`;

export const FARM = 'Ферма „Приозёрская“';
const PIZZA = { warehouseId: id(11), warehouseName: PIZZA_WAREHOUSE, venueName: PIZZA_VENUE } as const;
const SUSHI = { warehouseId: id(12), warehouseName: SUSHI_WAREHOUSE, venueName: SUSHI_VENUE } as const;
const COMMON = { warehouseId: id(13), warehouseName: COMMON_WAREHOUSE, venueName: null } as const;
export const PIZZA_WAREHOUSE_ID = PIZZA.warehouseId;

function rise(place: Pick<ShownRise, 'warehouseId' | 'warehouseName' | 'venueName'>, number: number, name: string, prices: Pick<ShownRise, 'earlierPrice' | 'price' | 'percent' | 'extraCost'>, changes: Partial<ShownRise> = {}): ShownRise {
  return { ...place, stockItemId: id(number), name, unit: 'kg', ...prices, since: '2026-12-24T11:05:00.000Z', receipts: 1, lastReceiptId: id(number + 50), supplierName: null, ...changes };
}

/** The example of the contract: 38 kg have come for 46 ₽ more. */
export const DEARER_CHICKEN = rise(PIZZA, 21, CHICKEN, { earlierPrice: '340', price: '386', percent: '13.5', extraCost: '1748' }, { supplierName: FARM });
export const DEARER_OIL = rise(SUSHI, 22, LONG_ITEM, { earlierPrice: '612.5', price: '775', percent: '26.5', extraCost: '812.5' }, { unit: 'l', since: '2026-12-10T07:00:00.000Z', receipts: 3 });
export const DEARER_EGGS = rise(PIZZA, 23, 'Яйцо', { earlierPrice: '10', price: '12.35', percent: '23.5', extraCost: '120.6' }, { unit: 'piece', since: '2026-12-20T07:00:00.000Z' });
export const DEARER_NAPKINS = rise(COMMON, 24, 'Салфетки', { earlierPrice: '0.3', price: '0.45', percent: '50', extraCost: '30' }, { unit: 'piece' });
/** 320 / 3 and then 352 / 2.9: neither ends, and the server keeps ten places. */
export const ENDLESS = rise(PIZZA, 25, 'Томаты', { earlierPrice: '106.6666666666', price: '121.3793103448', percent: '13.8', extraCost: '42.6666666666' });

/** A gram of it, 4 kopecks for a kilogram dearer. */
export const CHEAP_SPICE = rise(PIZZA, 26, 'Лавровый лист', { earlierPrice: '0.2', price: '0.24', percent: '20', extraCost: '0.00004' });

export const MILK_BELOW: ShownBelowZero = { ...SUSHI, stockItemId: id(31), name: 'Молоко', unit: 'l', kind: 'goods', quantity: '-3.4', since: '2026-12-25T15:00:00.000Z' };
export const SAUCE_BELOW: ShownBelowZero = { ...PIZZA, stockItemId: id(32), name: 'Соус «Цезарь»', unit: 'kg', kind: 'preparation', quantity: '-0.25', since: null };
export const SAFFRON_BELOW: ShownBelowZero = { ...COMMON, stockItemId: id(33), name: 'Шафран', unit: 'kg', kind: 'goods', quantity: '-0.0004', since: null };

const dish = (dishCode: string, dishName: string, quantity: string, sum: string): UnknownDish => ({ dishCode, dishName, quantity, sum });
export const TOM_YUM = 'Том-ям новогодний';
export const ONE_DISH: ShownUnknownDishes = { pointOfSaleName: 'Касса на Пушкина', venueId: DEAR_ID, venueName: DEAR, dishes: [dish('00911', TOM_YUM, '14', '6860')], sum: '6860', lastDay: DAY };
export const TWO_DISHES: ShownUnknownDishes = { pointOfSaleName: 'Касса на Советской', venueId: THRIFTY_ID, venueName: THRIFTY, dishes: [dish('00912', 'Морс облепиховый', '3', '330.5'), dish('00913', 'Чай с чабрецом', '2', '120')], sum: '450.5', lastDay: '2026-12-19' };
/** RMS does not know the till either. */
export const FIVE_DISHES: ShownUnknownDishes = {
  pointOfSaleName: null,
  venueId: null,
  venueName: null,
  dishes: [dish('1', 'Плов', '2', '500'), dish('2', 'Лагман', '1', '300'), dish('3', 'Самса', '2', '200'), dish('4', 'Айран', '1', '120'), dish('5', 'Лепёшка', '1', '80')],
  sum: '1200',
  lastDay: '2026-12-23',
};
/** The till has told no code. */
export const NAMELESS_CODE: ShownUnknownDishes = { ...ONE_DISH, dishes: [dish('', TOM_YUM, '14', '6860')] };
/** RMS knows the till, but its warehouse belongs to no venue. */
export const WITHOUT_VENUE: ShownUnknownDishes = { ...ONE_DISH, pointOfSaleName: 'Касса на ярмарке', venueId: null, venueName: null };

export function toDealWith(changes: Partial<ToDealWith>): ToDealWith {
  return { ...NOTHING_TO_DEAL_WITH, ...changes };
}
/** Six with money: 6 860, 1 748, 1 200, 812.50, 450.50 and 30. Two without. */
export const EIGHT = toDealWith({ priceRises: [DEARER_CHICKEN, DEARER_OIL, DEARER_NAPKINS], belowZero: [MILK_BELOW, SAUCE_BELOW], unknownDishes: [ONE_DISH, FIVE_DISHES, TWO_DISHES] });
/** Three warehouses, two of them with a venue. */
export const FOUR_RISES = toDealWith({ priceRises: [DEARER_CHICKEN, DEARER_OIL, DEARER_EGGS, DEARER_NAPKINS] });

/** One more than goes at once, a rouble each. */
export const TOO_MANY = toDealWith({
  priceRises: Array.from({ length: 201 }, (_rise, index) => ({ ...DEARER_NAPKINS, stockItemId: `01990000-0000-7000-8000-000000015${String(index).padStart(3, '0')}`, name: `Специя ${String(index + 1).padStart(3, '0')}, пакет`, extraCost: '1' })),
});

/** Long names and the largest sums that fit into a line of a phone. */
export const LARGE = toDealWith({
  priceRises: [
    { ...DEARER_OIL, warehouseName: 'Склад семейного кафе в торговом центре «Приозёрский», второй этаж у эскалатора', venueName: 'Семейное кафе «Лукошко» в торговом центре «Приозёрский», второй этаж у эскалатора', earlierPrice: '1234567.89', price: '9876543.21', percent: '700', extraCost: '99999999.99', receipts: 12, supplierName: 'Общество с ограниченной ответственностью «Продовольственная база Приозёрского района»' },
    ENDLESS,
  ],
  belowZero: [{ ...MILK_BELOW, name: LONG_ITEM, quantity: '-123456.789', warehouseName: 'Склад семейного кафе в торговом центре «Приозёрский», второй этаж у эскалатора' }],
  unknownDishes: [{ ...ONE_DISH, dishes: [dish('00911', LONG_DISH, '12345', '88888888.88')], sum: '88888888.88' }, { ...FIVE_DISHES, dishes: FIVE_DISHES.dishes.map((one) => ({ ...one, dishName: `${LONG_DISH}, ${one.dishName}` })) }],
});

export const JOURNAL = {
  hasOlder: false,
  entries: [
    {
      id: id(41),
      at: '2026-12-26T10:15:00.000Z',
      userName: OLGA,
      action: PRICE_RISE_REVIEWED,
      lines: [DEARER_CHICKEN, DEARER_OIL].map(({ stockItemId, name, unit, warehouseName, earlierPrice, price, extraCost }) => ({ stockItemId, name, unit, warehouseName, earlierPrice, price, extraCost })),
    },
  ],
};

/** Every address that these pages ask answers something. */
export const FULL = { ...MORNING, '/api/to-deal-with': EIGHT, '/api/audit-log': JOURNAL };
