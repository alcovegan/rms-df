import { decimal } from '@rms/domain';
import { describe, expect, test } from 'vitest';

import type { StoredRecipe } from '../recipes/recipe-store.ts';
import { type SaleFacts, salesOf, type ShiftToCost, type SoldLine } from './shift-sales.ts';

const [CAESAR, PASTA] = ['caesar', 'pasta'];
const CLOSED = new Date('2026-12-24T20:00:00Z');
const LOADED = new Date('2026-12-24T18:00:30Z');
const NOON = new Date('2026-12-24T09:00:00Z');
const LATER = new Date('2026-12-24T09:00:01Z');

const line = (dishCode: string | null, quantity: string, soldAt: Date | null = NOON, sum = '450'): SoldLine => ({ dishCode, quantity: decimal(quantity), sum: decimal(sum), soldAt });
const recipe = (id: string, dishId: string, validFrom: string, chicken: string, output = '1'): StoredRecipe => ({
  id,
  subject: { kind: 'dish', id: dishId },
  validFrom,
  recordingOrder: Number(id),
  authorId: 'olga',
  output: decimal(output),
  ingredients: [{ stockItemId: 'chicken', quantity: decimal(chicken) }],
});
const FACTS: SaleFacts = {
  matches: new Map([['12', CAESAR], ['13', CAESAR], ['27', PASTA]]),
  recipes: new Map([[CAESAR, [recipe('1', CAESAR, '2026-01-01', '0.15'), recipe('3', CAESAR, '2026-12-24', '0.2', '3'), recipe('2', CAESAR, '2026-12-25', '9')]]]),
};
const shift = (lines: readonly SoldLine[], changes: Partial<ShiftToCost> = {}): ShiftToCost => ({
  accountingDay: '2026-12-24',
  closedAt: CLOSED,
  loadedAt: LOADED,
  warehouseId: 'warehouse',
  lines,
  ...changes,
});
/** Numbers do not show their digits to `toEqual`. */
const shown = (sold: ShiftToCost, facts = FACTS) => JSON.parse(JSON.stringify(salesOf(sold, facts))) as object[];

test('lines with the same code and the same moment are one sale: portions are added up before the recipe is applied', () => {
  // A third of 0.2 is cut after ten places once and not twice.
  expect(shown(shift([line('12', '1'), line('12', '1', NOON, '430.5'), line('12', '1', LATER)]))).toEqual([
    { soldAt: NOON.toISOString(), dishCode: '12', dishId: CAESAR, recipeId: '3', problem: null, quantity: '2', sum: '880.5', taken: [{ stockItemId: 'chicken', quantity: '0.1333333333' }] },
    { soldAt: LATER.toISOString(), dishCode: '12', dishId: CAESAR, recipeId: '3', problem: null, quantity: '1', sum: '450', taken: [{ stockItemId: 'chicken', quantity: '0.0666666666' }] },
  ]);
});

test('two codes of one dish stay two sales', () => {
  expect(shown(shift([line('12', '1'), line('13', '1')]))).toMatchObject([{ dishCode: '12', dishId: CAESAR }, { dishCode: '13', dishId: CAESAR }]);
});

describe('the recipe', () => {
  test.each([
    ['2026-12-23', '1'],
    ['2026-12-24', '3'],
    ['2026-12-25', '2'],
  ])('is the one of the accounting day, whenever something was sold: %s', (accountingDay, recipeId) => {
    expect(shown(shift([line('12', '1')], { accountingDay }))).toMatchObject([{ recipeId }]);
  });
});

describe('without a time of its own', () => {
  test('something was sold when the shift was closed', () => {
    expect(shown(shift([line('12', '1', null)]))).toMatchObject([{ soldAt: CLOSED.toISOString() }]);
  });

  test('in an open shift when it was loaded', () => {
    expect(shown(shift([line('12', '1', null)], { closedAt: null }))).toMatchObject([{ soldAt: LOADED.toISOString() }]);
  });
});

test.each<[string, SoldLine, Partial<ShiftToCost>, object]>([
  ['without a match', line('99', '1'), { warehouseId: null }, { problem: 'unmatched', dishId: null, recipeId: null }],
  ['without a code', line(null, '1'), {}, { problem: 'unmatched', dishCode: null }],
  ['without a recipe', line('27', '1'), { warehouseId: null }, { problem: 'no_recipe', dishId: PASTA, recipeId: null }],
  ['before the first recipe', line('12', '1'), { accountingDay: '2025-12-31' }, { problem: 'no_recipe', dishId: CAESAR }],
  ['at an unknown point of sale', line('12', '1'), { warehouseId: null }, { problem: 'no_warehouse', dishId: CAESAR, recipeId: '3' }],
])('%s nothing is taken, and the first problem is named', (_what, sold, changes, expected) => {
  expect(shown(shift([sold], changes))).toMatchObject([{ ...expected, taken: [] }]);
});

test('what is given back takes nothing, also if as much was sold at the same moment', () => {
  expect(shown(shift([line('12', '-1'), line('27', '1')]))).toMatchObject([{ problem: null, quantity: '-1', taken: [] }, { problem: 'no_recipe' }]);
  expect(shown(shift([line('12', '2'), line('12', '-2')]))).toMatchObject([{ quantity: '0', taken: [] }]);
});
