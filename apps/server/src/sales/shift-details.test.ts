import { decimal } from '@rms/domain';
import { describe, expect, test } from 'vitest';

import type { TakenAmount } from '../database/schema.ts';
import { type CalculatedSale, describeCosting, describeDishes, describeTaken, foodCostOf, type NamedLine } from './shift-details.ts';

const NOON = new Date('2026-12-24T09:00:00Z');
const LATER = new Date('2026-12-24T10:00:00Z');
const SHIFT = { closedAt: new Date('2026-12-24T20:00:00Z'), loadedAt: new Date('2026-12-24T20:01:00Z') };
const DISHES = new Map([['caesar', { id: 'caesar', name: 'Салат «Цезарь»' }]]);

const line = (dishCode: string | null, dishName: string, quantity: string, sum: string, soldAt: Date | null = NOON): NamedLine => ({
  dishCode,
  dishName,
  quantity: decimal(quantity),
  sum: decimal(sum),
  soldAt,
});
const sale = (changes: Partial<CalculatedSale>): CalculatedSale => ({ soldAt: NOON, dishCode: '12', dishId: 'caesar', problem: null, cost: '60', taken: [], costs: [], ...changes });

test.each([
  ['619.6551724138', '4500', '13.8'],
  ['138.5', '1000', '13.9'],
  ['138.4999999999', '1000', '13.8'],
  ['300', '100', '300'],
  ['0', '100', '0'],
  ['5', '0', null],
  ['5', '-10', null],
  [null, '100', null],
])('a cost of %s of a revenue of %s is a food cost of %s', (cost, revenue, expected) => {
  expect(foodCostOf(cost, decimal(revenue))).toBe(expected);
});

describe('the costs of a shift', () => {
  const version = { id: 'second', revision: 3, total: '4500.00' };
  const costs = { shiftVersionId: 'second', revision: 3, isOutdated: false, cost: '619.6551724138', revenueWithoutCost: '180.0' };

  test('come with the food cost of the whole revenue', () => {
    expect(describeCosting(version, costs)).toEqual({ state: 'calculated', cost: '619.6551724138', foodCost: '13.8', revenueWithoutCost: '180' });
  });

  test.each<[string, Partial<typeof costs> | null]>([
    ['that has never been calculated', null],
    ['whose costs belong to an earlier version', { shiftVersionId: 'first' }],
    ['that has grown since', { revision: 2 }],
    ['whose recipes have changed since', { isOutdated: true }],
  ])('are not told of a shift %s', (_what, change) => {
    expect(describeCosting(version, change && { ...costs, ...change })).toEqual({ state: 'calculating', cost: null, foodCost: null, revenueWithoutCost: '0' });
  });
});

describe('the dishes of a shift', () => {
  test('have a row for every code and name, the largest sum first', () => {
    const lines = [line('12', 'Цезарь', '1', '450'), line('27', 'Паста', '1', '520'), line('12', 'Цезарь', '2', '900', LATER), line('12', 'Салат', '1', '100', null)];
    const sales = [
      sale({ cost: '60' }),
      sale({ soldAt: LATER, cost: '120.5' }),
      sale({ soldAt: SHIFT.closedAt, cost: '7' }),
      sale({ dishCode: '27', dishId: null, problem: 'unmatched', cost: null }),
    ];

    expect(describeDishes(lines, sales, DISHES, SHIFT)).toEqual([
      { dishCode: '12', dishName: 'Цезарь', dish: { id: 'caesar', name: 'Салат «Цезарь»' }, quantity: '3', sum: '1350', cost: '180.5', foodCost: '13.4', problem: null },
      { dishCode: '27', dishName: 'Паста', dish: null, quantity: '1', sum: '520', cost: null, foodCost: null, problem: 'unmatched' },
      { dishCode: '12', dishName: 'Салат', dish: { id: 'caesar', name: 'Салат «Цезарь»' }, quantity: '1', sum: '100', cost: '7', foodCost: '7', problem: null },
    ]);
  });

  test('have no cost if one of their sales has none: nobody had counted an ingredient yet', () => {
    const lines = [line('12', 'Цезарь', '1', '450'), line('12', 'Цезарь', '1', '450', LATER)];

    expect(describeDishes(lines, [sale({ cost: null }), sale({ soldAt: LATER })], DISHES, SHIFT)).toMatchObject([{ cost: null, foodCost: null, problem: 'no_price_yet' }]);
  });

  test('share the cost of one sale by their portions, and nothing of it gets lost', () => {
    const lines = [line('12', 'Цезарь', '1', '300'), line('12', 'Салат', '1', '200'), line('12', 'Сам', '1', '100')];

    expect(describeDishes(lines, [sale({ cost: '100' })], DISHES, SHIFT).map(({ cost }) => cost)).toEqual(['33.3333333333', '33.3333333333', '33.3333333334']);
  });

  test('that are not calculated yet have neither costs nor problems', () => {
    expect(describeDishes([line('12', 'Цезарь', '1', '450')], undefined, DISHES, SHIFT, new Map([['12', 'caesar']]))).toMatchObject([
      { dish: { id: 'caesar' }, cost: null, foodCost: null, problem: null },
    ]);
  });
});

test('what was taken is added up over all sales, without what nobody had counted yet', () => {
  const taken = (...amounts: readonly [string, string][]): TakenAmount[] => amounts.map(([stockItemId, quantity]) => ({ stockItemId, quantity }));
  const items = [
    { id: 'sauce', name: 'Соус', unit: 'kg', kind: 'preparation' },
    { id: 'chicken', name: 'Филе', unit: 'kg', kind: 'goods' },
  ] as const;
  const sales = [
    sale({ taken: taken(['chicken', '0.15'], ['sauce', '0.03']), costs: ['51', '9'] }),
    sale({ taken: taken(['chicken', '0.3'], ['basil', '1']), costs: ['102', null], cost: null }),
  ];

  expect(describeTaken(sales, items)).toEqual([
    { stockItemId: 'sauce', name: 'Соус', unit: 'kg', kind: 'preparation', quantity: '0.03', cost: '9' },
    { stockItemId: 'chicken', name: 'Филе', unit: 'kg', kind: 'goods', quantity: '0.45', cost: '153' },
  ]);
});
