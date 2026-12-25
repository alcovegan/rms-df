import { decimal } from '@rms/domain';
import { expect, test } from 'vitest';

import { type CalculatedSale, describeDishes, type NamedLine } from './shift-details.ts';

const NOON = new Date('2026-12-24T09:00:00Z');
const LATER = new Date('2026-12-24T10:00:00Z');
const SHIFT = { closedAt: new Date('2026-12-24T20:00:00Z'), loadedAt: new Date('2026-12-24T20:01:00Z') };
const CHICKEN = { id: 'chicken', name: 'Куриное филе' };
const SAUCE = { id: 'sauce', name: 'Соус «Цезарь»' };
/** By name, as the database gives them. */
const ITEMS = [CHICKEN, SAUCE];
const [NO_CHICKEN, NO_SAUCE] = [CHICKEN, SAUCE].map(({ id, name }) => ({ stockItemId: id, name }));

const line = (dishCode: string, dishName: string, soldAt = NOON): NamedLine => ({ dishCode, dishName, quantity: decimal('1'), sum: decimal('450'), soldAt });
const sale = (costs: CalculatedSale['costs'], changes: Partial<CalculatedSale> = {}): CalculatedSale => ({
  soldAt: NOON,
  dishCode: '12',
  dishId: 'caesar',
  problem: null,
  cost: costs?.includes(null) ? null : '60',
  taken: [SAUCE, CHICKEN].map(({ id }) => ({ stockItemId: id, quantity: '0.1' })),
  costs,
  ...changes,
});
const missingOf = (lines: readonly NamedLine[], sales: readonly CalculatedSale[] | undefined) =>
  describeDishes(lines, sales, new Map(), SHIFT, new Map(), ITEMS).map(({ missing }) => missing);

test('a dish names what had no price yet, also if that was so for a part of its portions only', () => {
  expect(missingOf([line('12', 'Цезарь'), line('12', 'Цезарь', LATER)], [sale([null, '51']), sale(['9', '51'], { soldAt: LATER })])).toEqual([[NO_SAUCE]]);
});

test('every ingredient is named once and by name, however many sales lacked it', () => {
  const sales = [sale([null, null]), sale([null, '51'], { soldAt: LATER })];

  expect(missingOf([line('12', 'Цезарь'), line('12', 'Цезарь', LATER)], sales)).toEqual([[NO_CHICKEN, NO_SAUCE]]);
});

test('one sale under two names lacks the same for both', () => {
  expect(missingOf([line('12', 'Цезарь'), line('12', 'Салат')], [sale([null, '51'])])).toEqual([[NO_SAUCE], [NO_SAUCE]]);
});

test('nothing is named for a dish with a cost, for another problem and as long as the shift is being calculated', () => {
  const other = sale(null, { dishCode: '27', dishId: null, problem: 'unmatched', cost: null, taken: [] });

  expect(missingOf([line('12', 'Цезарь'), line('27', 'Паста')], [sale(['9', '51']), other])).toEqual([[], []]);
  expect(missingOf([line('12', 'Цезарь')], undefined)).toEqual([[]]);
});
