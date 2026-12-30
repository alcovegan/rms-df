import * as fc from 'fast-check';
import { expect, test } from 'vitest';

import {
  averageReceipt,
  calculations,
  changeInPercent,
  decimal,
  figuresOfDay,
  figuresOfGroup,
  findCauses,
  foodCostOf,
  foodCostTargetOn,
  knownRevenueOf,
  overspendOf,
  sumUpDays,
  type TakenItem,
} from './index.ts';

const day = (revenue: string, cost: string | undefined, revenueWithoutCost = '0') => ({
  revenue: decimal(revenue),
  cost: cost === undefined ? undefined : decimal(cost),
  revenueWithoutCost: decimal(revenueWithoutCost),
});
const target = (percent: string) => decimal(percent);
/** Numbers as text, so that a difference can be read. */
const read = (value: object) => JSON.parse(JSON.stringify(value)) as unknown;

test('S5: 619.66 of 4500 roubles are 13.8 %, 0.8 above the target and 34.66 too much', () => {
  expect(read(figuresOfDay(day('4500', '619.6551724138'), target('13')))).toEqual({
    revenue: '4500',
    cost: '619.6551724138',
    revenueWithoutCost: '0',
    foodCost: '13.8',
    deviation: '0.8',
    overspend: '34.6551724138',
  });
});

test('a part without a cost: the food cost is that of the whole revenue and cannot be compared, the overspend is that of the rest', () => {
  expect(read(figuresOfDay(day('5020', '619.6551724138', '520'), target('13')))).toMatchObject({ foodCost: '12.3', overspend: '34.6551724138' });
  expect(figuresOfDay(day('5020', '619.6551724138', '520'), target('13')).deviation).toBeUndefined();
  expect(knownRevenueOf(day('5020', '1', '520')).toString()).toBe('4500');
});

test('without a cost or a target nothing is said, and nothing is 0', () => {
  expect(figuresOfDay(day('520', undefined, '520'), target('13'))).toMatchObject({ cost: undefined, foodCost: undefined, deviation: undefined, overspend: undefined });
  expect(figuresOfDay(day('4500', '600'), undefined)).toMatchObject({ deviation: undefined, overspend: undefined });
  expect(foodCostOf(decimal('5'), decimal('0'))).toBeUndefined();
});

test('several shifts or venues are added up, and a cost is only unknown if none of them has one', () => {
  expect(read(sumUpDays([day('100', '10.5'), day('200', undefined, '200'), day('50', '4.5')]))).toEqual({ revenue: '350', cost: '15', revenueWithoutCost: '200' });
  expect(sumUpDays([day('200', undefined, '200')]).cost).toBeUndefined();
});

test('the group: savings count against the overspend, and the target follows the revenue', () => {
  const dear = { target: target('20'), figures: figuresOfDay(day('1000', '300'), target('20')) };
  const thrifty = { target: target('5.5'), figures: figuresOfDay(day('3000', '100'), target('5.5')) };
  // (1000 x 20 + 3000 x 5.5) / 4000 = 9.125
  expect(read(figuresOfGroup([dear, thrifty]))).toEqual({ revenue: '4000', cost: '400', revenueWithoutCost: '0', foodCost: '10', target: '9.1', deviation: '0.9', overspend: '35' });
});

test('the group has no target as long as a venue with revenue has none, and the others keep their overspend', () => {
  const dear = { target: target('20'), figures: figuresOfDay(day('1000', '300'), target('20')) };
  const bare = { target: undefined, figures: figuresOfDay(day('400', '100'), undefined) };
  const idle = { target: undefined, figures: figuresOfDay(day('0', undefined), undefined) };
  expect(figuresOfGroup([dear, bare])).toMatchObject({ target: undefined, deviation: undefined });
  expect(figuresOfGroup([dear, bare]).overspend?.toString()).toBe('100');
  expect(figuresOfGroup([dear, idle]).target?.toString()).toBe('20');
  expect(figuresOfGroup([idle]).target).toBeUndefined();
});

const taken = (item: string, quantity: string, cost: string, earlier?: readonly [cost: string, quantity: string]): TakenItem => ({
  stockItemId: item,
  quantity: decimal(quantity),
  cost: decimal(cost),
  earlierPrice: earlier && { cost: decimal(earlier[0]), quantity: decimal(earlier[1]) },
});

test('a cause gives at least a fifth, the largest first, and equal ones go by the item', () => {
  const items = [taken('c', '1', '35', ['10', '1']), taken('a', '1', '65', ['40', '1']), taken('less', '1', '29.99', ['10', '1']), taken('fifth', '1', '30', ['10', '1'])];
  expect(findCauses(decimal('100'), items).map(({ stockItemId, contribution }) => [stockItemId, contribution.toString()])).toEqual([['a', '25'], ['c', '25'], ['fifth', '20']]);
});

test('nothing is a cause of a saving, and neither is an item without a price of then or one that came for nothing', () => {
  const dear = taken('oil', '1', '200', ['10', '1']);
  expect(findCauses(decimal('-1'), [dear])).toEqual([]);
  expect(findCauses(decimal('0'), [dear])).toEqual([]);
  expect(findCauses(undefined, [dear])).toEqual([]);
  expect(findCauses(decimal('10'), [taken('new', '1', '200'), taken('gift', '1', '200', ['0', '4'])])).toEqual([]);
});

test('an item of several warehouses is added up, each at its own price, and a third three times is a whole', () => {
  // At 1/3 of a rouble: each of them has become dearer by 1 - 1/3, together by exactly 2, and that is a fifth of 10.
  const items = Array.from({ length: 3 }, () => taken('oil', '1', '1', ['1', '3']));
  const [cause] = findCauses(decimal('10'), items);
  expect(cause?.contribution.toString()).toBe('2');
  expect([cause?.averagePrice, cause?.earlierAveragePrice].map(String)).toEqual(['1', '0.3333333333']);
});

test('the prices of a cause explain its contribution, also if one of the warehouses had no price then', () => {
  const [cause] = findCauses(decimal('10'), [taken('oil', '2', '60', ['20', '1']), taken('oil', '100', '900')]);
  expect(read(cause ?? {})).toEqual({ stockItemId: 'oil', contribution: '20', averagePrice: '30', earlierAveragePrice: '20' });
});

test('what a dish has overspent adds up to the overspend of the day', async () => {
  await fc.assert(
    fc.property(fc.array(fc.tuple(fc.nat(100_000), fc.nat(100_000)), { minLength: 1, maxLength: 6 }), fc.integer({ min: 1, max: 1000 }), (dishes, tenths) => {
      const percent = decimal(String(tenths)).times('0.1');
      const rows = dishes.map(([revenue, cost]) => day(String(revenue), String(cost)));
      const single = rows.map(({ revenue, cost }) => overspendOf(cost, revenue, percent) ?? decimal('0'));
      const whole = figuresOfDay(sumUpDays(rows), percent).overspend;
      expect(single.reduce((sum, one) => sum.plus(one)).toString()).toBe(whole?.toString());
    }),
  );
});

test('a target holds from its first day on, the first one for the days before it too', () => {
  const targets = [
    { percent: '30', validFrom: '2026-12-01', recordingOrder: 1 },
    { percent: '29', validFrom: '2026-12-01', recordingOrder: 2 },
    { percent: '20', validFrom: '2026-12-20', recordingOrder: 3 },
  ];
  const on = (one: string) => foodCostTargetOn(targets, one)?.percent;
  expect([on('2026-11-01'), on('2026-12-01'), on('2026-12-19'), on('2026-12-20'), on('2027-01-01')]).toEqual(['29', '29', '29', '20', '20']);
  expect(foodCostTargetOn([], '2026-12-01')).toBeUndefined();
});

test.each([
  ['4500', '3600', '25'],
  ['4500', '6000', '-25'],
  ['186050', '188930', '-1.5'],
  ['100', '100', '0'],
  ['100', '0', undefined],
  ['100', '-5', undefined],
])('from %s before %s it is a change of %s percent', (now, before, change) => {
  expect(changeInPercent(decimal(now), decimal(before))?.toString()).toBe(change);
});

test('an average receipt is rounded to kopecks, and there is none without receipts', () => {
  expect(averageReceipt(decimal('100'), 3)?.toString()).toBe('33.33');
  expect(averageReceipt(decimal('4500'), 10)?.toString()).toBe('450');
  expect(averageReceipt(decimal('0'), 0)).toBeUndefined();
});

test('venue-day by its name: money with two places, percentages without zeros at the end', () => {
  const input = {
    target: '14',
    sales: [{ revenue: '4000', cost: '600' }, { revenue: '500', cost: '19.6551724138' }, { revenue: '10', cost: null }],
    items: [{ item: 'chicken', quantity: '1.5', cost: '529.6551724138', earlierPrice: '340' }, { item: 'gift', quantity: '1', cost: '90', earlierPrice: '0' }],
  };
  expect(calculations['venue-day']?.(input)).toEqual({ revenue: '4510.00', cost: '619.66', revenueWithoutCost: '10.00', foodCost: '13.7', deviation: null, overspend: '-10.34', causes: [] });
  expect(calculations['venue-day']?.({ ...input, target: '13', sales: [{ revenue: '4500', cost: '619.6551724138' }] })).toEqual({
    revenue: '4500.00',
    cost: '619.66',
    revenueWithoutCost: '0.00',
    foodCost: '13.8',
    deviation: '0.8',
    overspend: '34.66',
    causes: [{ item: 'chicken', contribution: '19.66' }],
  });
  expect(calculations['venue-day']?.({ target: null, sales: [], items: [] })).toEqual({ revenue: '0.00', cost: null, revenueWithoutCost: '0.00', foodCost: null, deviation: null, overspend: null, causes: [] });
  expect(() => calculations['venue-day']?.({ target: 13, sales: [], items: [] })).toThrow(/"target"/);
});

test('the target of a group is rounded, exactly half goes up', () => {
  const venues = ['20', '5.5'].map((percent) => ({ target: target(percent), figures: figuresOfDay(day('1000', '150'), target(percent)) }));
  // (1000 x 20 + 1000 x 5.5) / 2000 = 12.75, and the food cost is 15.
  expect(read(figuresOfGroup(venues))).toMatchObject({ target: '12.8', deviation: '2.2' });
});

test('a group in which no venue has a target has no overspend, and that is not 0', () => {
  const bare = { target: undefined, figures: figuresOfDay(day('400', '100'), undefined) };
  expect(figuresOfGroup([bare, bare]).overspend).toBeUndefined();
});

test.each([[['less', 'most', 'same a', 'same b']], [['same b', 'same a', 'most', 'less']], [['same a', 'most', 'less', 'same b']], [['most', 'same b', 'less', 'same a']]])(
  'the causes stand in the same order, whatever came first: %j',
  (items) => {
    const costs: Readonly<Record<string, string>> = { most: '60', 'same a': '50', 'same b': '50', less: '40' };
    const causes = findCauses(decimal('100'), items.map((item) => taken(item, '1', costs[item] ?? '0', ['10', '1'])));
    expect(causes.map(({ stockItemId }) => stockItemId)).toEqual(['most', 'same a', 'same b', 'less']);
  },
);

test('the prices of a cause are rounded in the last place, not cut', () => {
  // 5 for 3 now, and 2 for 3 then.
  const [cause] = findCauses(decimal('10'), [taken('oil', '3', '5', ['2', '3'])]);
  expect(read(cause ?? {})).toEqual({ stockItemId: 'oil', contribution: '3', averagePrice: '1.6666666667', earlierAveragePrice: '0.6666666667' });
});

test('the last digit of a contribution is right also if the price of then is a fraction right above a half of it', () => {
  // 0.000000005 / 0.9999999999 = 0.00000000500000000050000000005…, and 2 without it is 1.99999999499999999949999999994…
  const [cause] = findCauses(decimal('1'), [taken('oil', '1', '2', ['0.000000005', '0.9999999999'])]);
  expect(cause?.contribution.toString()).toBe('1.999999994999999999');
});

test.each([
  ['5', '3', '66.7'],
  ['1', '3', '-66.7'],
])('a change from %s before %s is rounded to %s percent, not cut', (now, before, change) => {
  expect(changeInPercent(decimal(now), decimal(before))?.toString()).toBe(change);
});

test('two thirds of a kopeck in an average receipt are a whole one', () => {
  expect(averageReceipt(decimal('200'), 3)?.toString()).toBe('66.67');
});
