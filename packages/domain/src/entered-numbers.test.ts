import { expect, test } from 'vitest';

import { AGREED_PRICE, COUNTED_QUANTITY, findNumberProblem, FOOD_COST_TARGET, PRICE, RECEIVED_QUANTITY, RECIPE_QUANTITY } from './index.ts';

test.each([
  ['0.001', undefined],
  ['9.5', undefined],
  ['9.500', undefined],
  ['999999.999', undefined],
  ['', 'missing'],
  ['0', 'zero'],
  ['0.000', 'zero'],
  ['-1', 'negative'],
  ['-0.0005', 'negative'],
  ['1.0005', 'too_many_places'],
  ['1.0000', 'too_many_places'],
  ['1000000', 'too_large'],
  ['1e3', 'not_a_number'],
  ['9,5', 'not_a_number'],
  ['9.', 'not_a_number'],
  ['9.5.1', 'not_a_number'],
  [' 9.5', 'not_a_number'],
  ['NaN', 'not_a_number'],
])('a received quantity "%s": %s', (text, problem) => {
  expect(findNumberProblem(text, RECEIVED_QUANTITY)).toBe(problem);
});

test('a counted quantity may be zero, but not less', () => {
  expect(findNumberProblem('0', COUNTED_QUANTITY)).toBeUndefined();
  expect(findNumberProblem('-1', COUNTED_QUANTITY)).toBe('negative');
});

test.each([
  ['0', undefined],
  ['360.05', undefined],
  ['9999999.99', undefined],
  ['360.005', 'too_many_places'],
  ['10000000', 'too_large'],
  ['-0.01', 'negative'],
])('a price "%s": %s', (text, problem) => {
  expect(findNumberProblem(text, PRICE)).toBe(problem);
});

test.each([
  ['0.001', undefined],
  ['999999.999', undefined],
  ['0', 'zero'],
  ['1.0005', 'too_many_places'],
  ['1000000', 'too_large'],
])('a quantity of a recipe "%s": %s', (text, problem) => {
  expect(findNumberProblem(text, RECIPE_QUANTITY)).toBe(problem);
});

test.each([
  ['0.01', undefined],
  ['9999999.99', undefined],
  ['0', 'zero'],
  ['360.005', 'too_many_places'],
  ['10000000', 'too_large'],
])('a price agreed with a supplier "%s": %s', (text, problem) => {
  expect(findNumberProblem(text, AGREED_PRICE)).toBe(problem);
});

test.each([
  ['0.1', undefined],
  ['13.5', undefined],
  ['100', undefined],
  ['0', 'zero'],
  ['13.55', 'too_many_places'],
  ['100.1', 'too_large'],
])('a food cost target of "%s" percent: %s', (text, problem) => {
  expect(findNumberProblem(text, FOOD_COST_TARGET)).toBe(problem);
});
