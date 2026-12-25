import { decimal, type StockBalance } from '@rms/domain';
import { describe, expect, test } from 'vitest';

import { findChanges, findCorrected } from './balances.ts';
import { cookingSchema, toCooking } from './document-body.ts';
import { findNewPrices, isSameCooking, leadsTo } from './document-content.ts';

const lines = (...prices: string[]) => prices.map((price, index) => ({ lineNumber: index + 1, price: decimal(price) }));
const prices = (all: Readonly<Record<number, string>>) => new Map(Object.entries(all).map(([line, price]) => [Number(line), decimal(price)]));

describe('new prices', () => {
  test('are only those that are really different', () => {
    const changed = findNewPrices(lines('250', '12', '300.50'), prices({ 1: '250.00', 2: '12.01', 3: '300.5' }));

    expect([...(changed ?? [])].map(([line, price]) => `${line}: ${price.toString()}`)).toEqual(['2: 12.01']);
  });

  test('for a line that is not there do not exist', () => {
    expect(findNewPrices(lines('250'), prices({ 2: '1' }))).toBeUndefined();
  });

  test.each<[string, Readonly<Record<number, string>>, boolean]>([
    ['the same ones', { 1: '260' }, true],
    ['in another spelling, with one that stays', { 1: '260.00', 2: '12.0' }, true],
    ['another price', { 1: '261' }, false],
    ['another line', { 2: '260' }, false],
    ['one more', { 1: '260', 2: '13' }, false],
    ['a line that is not there', { 1: '260', 3: '1' }, false],
  ])('lead from one version to the next: %s', (_what, sent, expected) => {
    expect(leadsTo(lines('250', '12'), prices(sent), lines('260', '12'))).toBe(expected);
  });
});

describe('what has changed in a warehouse', () => {
  const stored = [
    { stockItemId: 'oil', quantity: '2.0', cost: '500.00' },
    { stockItemId: 'egg', quantity: '0', cost: '0' },
    { stockItemId: 'ghost', quantity: '1', cost: '1' },
  ];
  const balance = (quantity: string, cost: string): StockBalance => ({ quantity: decimal(quantity), cost: decimal(cost) });
  const calculated = new Map([['oil', balance('2', '500')], ['egg', balance('0', '0')], ['sauce', balance('2', '600')]]);

  test('is written, and what nobody knows is removed', () => {
    expect(findChanges(stored, calculated)).toEqual({ changed: [{ stockItemId: 'sauce', quantity: '2', cost: '600' }], gone: ['ghost'] });
  });

  test('is told after a correction with the average price from before', () => {
    const after = new Map([['oil', balance('2', '520')], ['egg', balance('0', '0')], ['ghost', balance('1', '1')]]);

    expect(findCorrected(stored, after)).toEqual([{ stockItemId: 'oil', quantity: '2', cost: '520', averagePriceBefore: '250.00' }]);
  });
});

test('a cooking is the same if its values are, however they are written', () => {
  const body = {
    id: '4b3f5a52-61a7-4c55-9d5e-0c3c0f1f2a10',
    warehouseId: '019b7000-0000-7000-8000-000000000401',
    happenedAt: '2026-12-25T09:00:10.000Z',
    preparationId: '019b7000-0000-7000-8000-000000000651',
    quantity: '2',
    recipeId: '019b7000-0000-7000-8000-000000000801',
  };
  const contentOf = (changes: Partial<typeof body> = {}, author = 'anna') => toCooking(cookingSchema.parse({ ...body, ...changes }), author);

  expect(isSameCooking(contentOf(), contentOf({ quantity: '2.000', happenedAt: '2026-12-25T12:00:10+03:00', recipeId: body.recipeId.toUpperCase() }))).toBe(true);
  for (const change of [{ quantity: '2.001' }, { recipeId: body.warehouseId }, { preparationId: body.recipeId }, { warehouseId: body.recipeId }, { happenedAt: '2026-12-25T09:00:11Z' }]) {
    expect(isSameCooking(contentOf(), contentOf(change)), `${JSON.stringify(change)}`).toBe(false);
  }
  expect(isSameCooking(contentOf(), contentOf({}, 'petr'))).toBe(false);
});
