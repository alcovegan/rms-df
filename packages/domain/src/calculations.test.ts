import { expect, test } from 'vitest';

import { calculations } from './index.ts';

test.each([
  ['176.505', '176.51'],
  ['-176.505', '-176.51'],
  ['10', '10.00'],
])('round-money: %s becomes %s', (amount, rounded) => {
  expect(calculations['round-money']?.({ amount })).toEqual({ rounded });
});

test.each([undefined, null, {}, { amount: 176.505 }, { amount: 'a lot' }])('round-money refuses %j', (input) => {
  expect(() => calculations['round-money']?.(input)).toThrow(/"amount"|decimal number/);
});

test('shift-total refuses a list with a number of JavaScript among the texts', () => {
  expect(() => calculations['shift-total']?.({ sums: ['450.5', 0.07] })).toThrow(/list of texts in "sums"/);
});
