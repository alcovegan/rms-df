import { dayAfter } from './kitchen-api.js';
import type { ChartDay, DayDish, DayItem, Figures, Morning, MorningVenue, ShownCause, ShownSale, UnknownCost, VenueDay } from './morning-api.js';

/**
 * Answers of the server that are put together by the scenario: the morning of 26 December in three venues, and everything
 * that can be missing on it. The figures agree with each other, as those of the server do.
 */
const id = (number: number) => `01990000-0000-7000-8000-0000000010${number}`;

export const DAY = '2026-12-25';
export const COMPARED_DAY = '2026-12-18';
export const DEAR_ID = id(11);
export const THRIFTY_ID = id(12);
export const LONG_ID = id(13);
export const DEAR = 'Пушкина, 12';
export const THRIFTY = 'Советская';
export const LONG_VENUE = 'Семейное кафе «Лукошко» в торговом центре «Приозёрский», второй этаж у эскалатора';
export const CHICKEN = 'Куриное филе';
export const LONG_ITEM = 'Масло оливковое нерафинированное первого холодного отжима, жестяная банка пять литров';
export const LONG_DISH = 'Салат «Цезарь» с куриным филе, пармезаном и перепелиными яйцами, большая порция на компанию';
export const SHIFT_ID = id(21);

/** S5. */
export const S5: Figures = {
  state: 'calculated',
  shiftCount: 1,
  openShiftCount: 0,
  receiptCount: 10,
  revenue: '4500',
  comparedRevenue: '3600',
  cost: '619.6551724138',
  foodCost: '13.8',
  revenueWithoutCost: '0',
  overspend: '34.6551724138',
  deviation: '0.8',
};
export const NO_SHIFT: Figures = {
  state: 'calculated',
  shiftCount: 0,
  openShiftCount: 0,
  receiptCount: 0,
  revenue: null,
  comparedRevenue: null,
  cost: null,
  foodCost: null,
  revenueWithoutCost: null,
  overspend: null,
  deviation: null,
};
export const CALCULATING: Figures = { ...S5, state: 'calculating', cost: null, foodCost: null, revenueWithoutCost: null, overspend: null, deviation: null };
export const NO_COST: Figures = { ...S5, cost: null, foodCost: null, revenueWithoutCost: '4500', overspend: null, deviation: null };
/** The pasta for 520 has no recipe. */
export const INCOMPLETE: Figures = { ...S5, revenue: '5020', receiptCount: 11, foodCost: '12.3', revenueWithoutCost: '520', deviation: null };
export const NO_TARGET: Figures = { ...S5, overspend: null, deviation: null };
export const SAVING: Figures = { ...S5, cost: '560.689655172', foodCost: '12.5', overspend: '-24.310344828', deviation: '-0.5' };

export const DEARER_CHICKEN: ShownCause = { stockItemId: id(41), name: CHICKEN, unit: 'kg', kind: 'goods', contribution: '19.6551724138', averagePrice: '353.1034482759', earlierAveragePrice: '340' };
export const NO_RECIPE: UnknownCost = { problem: 'no_recipe', revenue: '520', dishNames: ['Паста карбонара'] };

/** So many days ago nobody has worked, and so many days ago a dish had no recipe. */
export const DAY_WITHOUT_SHIFT = 2;
export const INCOMPLETE_DAY = 3;

/** 28 days that go up and down around 13 %. The last one has the given figures. */
export function chartOf(last: Figures, target: string | null, day = DAY): ChartDay[] {
  return Array.from({ length: 28 }, (_day, index): ChartDay => {
    const back = 27 - index;
    const on = dayAfter(day, -back);
    const { state, revenue, foodCost, revenueWithoutCost, overspend } = last;
    if (back === 0) return { day: on, state, revenue, foodCost, revenueWithoutCost, overspend, target };
    if (back === DAY_WITHOUT_SHIFT || back === 20) return { day: on, state: 'calculated', revenue: null, foodCost: null, revenueWithoutCost: null, overspend: null, target };
    const over = ((index * 7) % 11) - 4;
    const ofDay = 3000 + ((index * 37) % 13) * 100;
    const withoutCost = back === INCOMPLETE_DAY ? 300 : 0;
    const share = (ofDay * 0.13 + over * 10) / ofDay;
    return {
      day: on,
      state: 'calculated',
      revenue: String(ofDay + withoutCost),
      foodCost: (Math.round((share * ofDay * 1000) / (ofDay + withoutCost)) / 10).toString(),
      revenueWithoutCost: String(withoutCost),
      overspend: target === null ? null : String(over * 10 + 0.5),
      target,
    };
  });
}

/** What the chart says about so many days before yesterday. */
export function chartDayBefore(back: number): ChartDay {
  const found = chartOf(S5, '13').at(-1 - back);
  if (!found) throw new Error('The chart has 28 days');
  return found;
}

export function venueWith(figures: Figures, changes: Partial<MorningVenue> = {}): MorningVenue {
  const target = changes.target === undefined ? '13' : changes.target;
  return { id: DEAR_ID, name: DEAR, city: 'Приозёрск', brandNames: ['Лукошко Пицца'], hasTill: true, target, ...figures, causes: [], unknownCosts: [], days: chartOf(figures, target), ...changes };
}

const EXCHANGE = { state: 'ok', lastSuccessAt: '2026-12-26T05:00:00.000Z', nextAttemptAt: '2026-12-26T05:00:15.000Z' };

export function morningOf(venues: readonly MorningVenue[], group: Morning['group'], changes: Partial<Morning> = {}): Morning {
  return { day: DAY, comparedDay: COMPARED_DAY, exchange: EXCHANGE, group, venues, unassigned: { shiftCount: 0, revenue: '0' }, days: chartOf(group, group.target), ...changes };
}

/** One venue, so the group says the same. */
export function morningOfOne(figures: Figures, changes: Partial<MorningVenue> = {}, ofMorning: Partial<Morning> = {}): Morning {
  const venue = venueWith(figures, changes);
  return morningOf([venue], { ...figures, target: figures.revenue === null ? null : venue.target }, ofMorning);
}

const DEAR_FIGURES: Figures = { ...S5, receiptCount: 83, revenue: '54700', comparedRevenue: '50000', cost: '8150.5', foodCost: '14.9', overspend: '1039.5', deviation: '1.9' };
const THRIFTY_FIGURES: Figures = { ...S5, receiptCount: 71, revenue: '38950.5', comparedRevenue: null, cost: '4829.065', foodCost: '12.4', overspend: '-234.5', deviation: '-0.6' };
const LONG_FIGURES: Figures = { ...S5, receiptCount: 112, openShiftCount: 1, revenue: '92400', comparedRevenue: '99000', cost: '12382.3', foodCost: '13.4', overspend: '370.3', deviation: '0.4' };

/** Three venues: 1 039.50 and 370.30 too much, 234.50 less than planned. */
export const THREE: Morning = morningOf(
  [
    venueWith(DEAR_FIGURES, { causes: [{ ...DEARER_CHICKEN, contribution: '412.337' }, { stockItemId: id(42), name: LONG_ITEM, unit: 'l', kind: 'goods', contribution: '230.004', averagePrice: '612.5', earlierAveragePrice: '540' }, { stockItemId: id(43), name: 'Соус «Цезарь»', unit: 'kg', kind: 'preparation', contribution: '209.1', averagePrice: '330', earlierAveragePrice: '300' }] }),
    venueWith(LONG_FIGURES, { id: LONG_ID, name: LONG_VENUE, brandNames: ['Лукошко Пицца', 'Лукошко Суши'] }),
    venueWith(THRIFTY_FIGURES, { id: THRIFTY_ID, name: THRIFTY, city: 'Верхнеприозёрск-на-Каменке' }),
  ],
  {
    ...S5,
    shiftCount: 3,
    openShiftCount: 1,
    receiptCount: 266,
    revenue: '186050.5',
    comparedRevenue: '149000',
    cost: '25361.865',
    foodCost: '13.6',
    overspend: '1175.3',
    deviation: '0.6',
    target: '13',
  },
);

/** Everything that may be missing in one group: every venue lacks something else. */
export const MISSING: Morning = morningOf(
  [
    venueWith(INCOMPLETE, { unknownCosts: [NO_RECIPE], causes: [DEARER_CHICKEN] }),
    venueWith(NO_TARGET, { id: id(14), name: 'Без плана', target: null }),
    venueWith(CALCULATING, { id: id(15), name: 'Ещё считается' }),
    venueWith(NO_COST, { id: id(16), name: 'Без рецептур', unknownCosts: [{ problem: 'no_recipe', revenue: '4500', dishNames: ['Борщ', 'Пельмени', 'Компот', 'Кисель'] }] }),
    venueWith(NO_SHIFT, { id: id(17), name: 'Выходной' }),
    venueWith(NO_SHIFT, { id: id(18), name: 'Без кассы', hasTill: false, target: null }),
  ],
  { ...CALCULATING, shiftCount: 4, receiptCount: 41, revenue: '18520', comparedRevenue: '14400', target: null },
  { unassigned: { shiftCount: 2, revenue: '5001.5' } },
);

const dish = (code: string, dishName: string, figures: Partial<DayDish>): DayDish & { readonly missing: readonly object[] } => ({
  dishCode: code,
  dishName,
  dish: { id: id(30 + Number(code)), name: dishName },
  quantity: '10',
  sum: '4500',
  cost: '619.6551724138',
  foodCost: '13.8',
  problem: null,
  overspend: '34.6551724138',
  missing: [],
  ...figures,
});

export const CAESAR_DISH = dish('1', 'Салат «Цезарь»', {});
export const PASTA_DISH = dish('2', 'Паста карбонара', { quantity: '1', sum: '520', cost: null, foodCost: null, problem: 'no_recipe', overspend: null });

export const CHICKEN_ITEM: DayItem = {
  stockItemId: id(41),
  name: CHICKEN,
  unit: 'kg',
  kind: 'goods',
  quantity: '1.5',
  cost: '529.6551724138',
  averagePrice: '353.1034482759',
  documents: [
    { id: id(51), kind: 'goods_receipt', happenedAt: '2026-12-24T11:05:00.000Z', userName: 'Анна Волкова', quantity: '9.5', price: '360', ingredients: [] },
    { id: id(52), kind: 'stocktake', happenedAt: '2026-11-15T07:00:00.000Z', userName: 'Ольга Соколова', quantity: '5', price: '340', ingredients: [] },
  ],
  hasEarlierDocuments: false,
};
export const SAUCE_ITEM: DayItem = {
  stockItemId: id(43),
  name: 'Соус «Цезарь»',
  unit: 'kg',
  kind: 'preparation',
  quantity: '0.3',
  cost: '90',
  averagePrice: '300',
  documents: [
    {
      id: id(53),
      kind: 'cooking',
      happenedAt: '2026-12-24T12:30:00.000Z',
      userName: 'Пётр Лебедев',
      quantity: '2',
      price: null,
      ingredients: [
        { name: 'Масло оливковое', unit: 'l', quantity: '1.2' },
        { name: 'Яйцо', unit: 'piece', quantity: '10' },
      ],
    },
  ],
  hasEarlierDocuments: true,
};

type AnsweredDay = Omit<VenueDay, 'shifts'> & { readonly shifts: readonly object[] };

const SHIFT = { id: SHIFT_ID, number: 241, accountingDay: DAY, openedAt: '2026-12-25T06:00:00.000Z', closedAt: '2026-12-25T20:30:00.000Z', receiptCount: 10, total: '4500', costing: { state: 'calculated', cost: '619.6551724138', foodCost: '13.8', revenueWithoutCost: '0' } };

export const S5_DAY: AnsweredDay = {
  venue: { id: DEAR_ID, name: DEAR },
  day: DAY,
  target: '13',
  ...S5,
  causes: [DEARER_CHICKEN],
  shifts: [SHIFT],
  dishes: [CAESAR_DISH],
  items: [CHICKEN_ITEM, SAUCE_ITEM],
};
export const INCOMPLETE_VENUE_DAY: AnsweredDay = { ...S5_DAY, ...INCOMPLETE, dishes: [CAESAR_DISH, PASTA_DISH], shifts: [{ ...SHIFT, total: '5020', receiptCount: 11 }] };
export const EMPTY_VENUE_DAY: AnsweredDay = { ...S5_DAY, ...NO_SHIFT, causes: [], shifts: [], dishes: [], items: [] };
export const CALCULATING_VENUE_DAY: AnsweredDay = { ...S5_DAY, ...CALCULATING, causes: [], dishes: [{ ...CAESAR_DISH, cost: null, foodCost: null, overspend: null }], items: [], shifts: [{ ...SHIFT, costing: { state: 'calculating', cost: null, foodCost: null, revenueWithoutCost: '0' } }] };
/** Long names, large sums, a dish of every kind and two shifts. */
export const LARGE_VENUE_DAY: AnsweredDay = {
  ...S5_DAY,
  venue: { id: DEAR_ID, name: LONG_VENUE },
  ...S5,
  shiftCount: 2,
  openShiftCount: 1,
  receiptCount: 1204,
  revenue: '99999999.99',
  comparedRevenue: '88888888.88',
  cost: '13888888.88',
  foodCost: '13.9',
  revenueWithoutCost: '7777777.77',
  overspend: '1900000.0014',
  deviation: null,
  causes: [{ ...DEARER_CHICKEN, name: LONG_ITEM, contribution: '1200000.5' }],
  shifts: [SHIFT, { ...SHIFT, id: id(22), number: 242, closedAt: null, total: '95499999.99', receiptCount: 1194 }],
  dishes: [
    dish('3', LONG_DISH, { quantity: '12345', sum: '92222222.22', cost: '13888888.88', foodCost: '15.1', overspend: '1900000.0014' }),
    dish('4', 'Борщ из кассы', { dish: null, cost: null, foodCost: null, problem: 'unmatched', overspend: null, sum: '7777777.77' }),
    PASTA_DISH,
  ],
  items: [{ ...CHICKEN_ITEM, name: LONG_ITEM, quantity: '12345.6789', cost: '13888888.88', averagePrice: '1125.0004' }, SAUCE_ITEM],
};

/** Ten receipts of one portion, one every hour. */
export const TEN_SALES: { readonly count: number; readonly sales: readonly ShownSale[] } = {
  count: 10,
  sales: Array.from({ length: 10 }, (_sale, index) => ({
    shiftId: SHIFT_ID,
    shiftNumber: 241,
    soldAt: `2026-12-25T${String(16 - index).padStart(2, '0')}:15:00.000Z`,
    receiptNumbers: [110 - index],
    quantity: '1',
    sum: '450',
    cost: '61.9655172414',
  })),
};

const USERS = { users: [{ id: id(61), name: 'Ольга Соколова', position: 'владелец' }, { id: id(62), name: 'Анна Волкова', position: 'управляющий' }] };

export function shiftsReport(...shifts: readonly object[]): object {
  return { exchange: EXCHANGE, shifts };
}
/** One that was opened today. */
export const SHIFT_OF_TODAY = { ...SHIFT, id: id(23), number: 243, accountingDay: dayAfter(DAY, 1), openedAt: '2026-12-26T04:00:00.000Z', closedAt: null, receiptCount: 3, total: '900' };

export const TARGET_ENTRY = {
  id: id(71),
  at: '2026-12-26T05:10:00.000Z',
  userName: 'Ольга Соколова',
  action: 'food_cost_target_recorded',
  venue: { id: DEAR_ID, name: DEAR },
  percent: '13',
  previousPercent: '12',
  validFrom: DAY,
  lines: [],
};

/** What ticket 11 asks for: nobody has counted anything. Whatever has no answer here goes on to the running system. */
const NO_SHORTAGES = { cost: '0', lastCountAt: null, warehouses: [] };
/** And ticket 15: there is nothing to deal with. */
export const NOTHING_TO_DEAL_WITH = { priceRises: [], belowZero: [], unknownDishes: [] };

/** Every address that these pages ask answers something. */
export const FULL = {
  '/api/shortages': NO_SHORTAGES,
  '/api/to-deal-with': NOTHING_TO_DEAL_WITH,
  '/api/morning': THREE,
  [`/api/venues/${DEAR_ID}/days/${DAY}`]: S5_DAY,
  [`/api/venues/${DEAR_ID}/days/${DAY}/sales`]: TEN_SALES,
  '/api/shifts': shiftsReport(SHIFT),
  '/api/users': USERS,
  '/api/audit-log': { hasOlder: false, entries: [TARGET_ENTRY, { ...TARGET_ENTRY, id: id(72), at: '2026-12-20T05:10:00.000Z', percent: '12', previousPercent: null, validFrom: '2026-12-19' }] },
};
