import * as fc from 'fast-check';
import { expect, test } from 'vitest';

import { calculations, decimal, sumOf } from './index.ts';

test('adds up exactly, also returns and discounts', () => {
  expect(sumOf([decimal('0.1'), decimal('0.2'), decimal('-0.05')]).toString()).toBe('0.25');
});

test('nothing adds up to zero', () => {
  expect(sumOf([]).toString()).toBe('0');
});

test('any sums in kopecks add up as whole numbers do', async () => {
  const kopecks = fc.bigInt({ min: -(10n ** 15n), max: 10n ** 15n });

  await fc.assert(
    fc.property(fc.array(kopecks), (amounts) => {
      const total = sumOf(amounts.map((amount) => decimal(String(amount)).dividedBy('100')));
      const expected = amounts.reduce((left, amount) => left + amount, 0n);
      expect(total.times('100').toString()).toBe(String(expected));
    }),
  );
});

test('shift-total: the exact sum of the sale lines', () => {
  expect(calculations['shift-total']?.({ sums: ['1234567.89', '-0.07', '12.00'] })).toEqual({ total: '1234579.82' });
});

test.each([undefined, {}, { sums: '1' }, { sums: [1] }, { sums: ['a lot'] }])('shift-total refuses %j', (input) => {
  expect(() => calculations['shift-total']?.(input)).toThrow(/"sums"|decimal number/);
});
