import * as fc from 'fast-check';
import { expect, test } from 'vitest';

import { decimal } from './index.ts';

const PLACES = 10;

test.each([
  // 2 / 3 of 1, 0.666…
  ['1', '2', '3', '0.6666666666', '0.6666666667'],
  ['-1', '2', '3', '-0.6666666666', '-0.6666666667'],
  // 0.01 x 0.006 / 3.072 = 0.00001953125: exactly half of the last place.
  ['0.01', '0.006', '3.072', '0.0000195312', '0.0000195313'],
  ['600', '2', '2', '600', '600'],
  ['0.001', '0.001', '999999.999', '0', '0'],
  ['0', '5', '7', '0', '0'],
])('%s x %s / %s: cut %s, rounded %s', (value, numerator, denominator, cut, rounded) => {
  expect(decimal(value).timesFraction(numerator, denominator, PLACES, 'cut').toString()).toBe(cut);
  expect(decimal(value).timesFraction(numerator, denominator, PLACES, 'half_away_from_zero').toString()).toBe(rounded);
});

test('nothing gets lost, however many digits the product has', () => {
  // The product has 51 digits. Dividing it by the same number again gives back the first one.
  const [cost, quantity] = ['19999999960000123456.0100212345', '999999.9991234567'];

  expect(decimal(cost).timesFraction(quantity, quantity, PLACES, 'cut').toString()).toBe(cost);
  expect(() => decimal('1').timesFraction('1', '0', PLACES, 'cut')).toThrow(RangeError);
});

const units = fc.bigInt({ min: 0n, max: 10n ** 26n });

function withTenPlaces(whole: bigint): string {
  const digits = String(whole).padStart(PLACES + 1, '0');
  return `${digits.slice(0, -PLACES)}.${digits.slice(-PLACES)}`;
}

test('it agrees with whole numbers', async () => {
  await fc.assert(
    fc.property(units, units, fc.bigInt({ min: 1n, max: 10n ** 26n }), (value, numerator, denominator) => {
      const fraction = (rounding: 'cut' | 'half_away_from_zero') =>
        decimal(withTenPlaces(value))
          .timesFraction(withTenPlaces(numerator), withTenPlaces(denominator), PLACES, rounding)
          .toFixed(PLACES);

      expect(fraction('cut')).toBe(withTenPlaces((value * numerator) / denominator));
      expect(fraction('half_away_from_zero')).toBe(withTenPlaces((2n * value * numerator + denominator) / (2n * denominator)));
    }),
  );
});

test.each([
  ['1', '-0.6666666666', '-0.6666666667'],
  ['-1', '0.6666666666', '0.6666666667'],
])('%s x 2 / -3: a denominator below zero is rounded away from zero too', (value, cut, rounded) => {
  expect(decimal(value).timesFraction('2', '-3', PLACES, 'cut').toString()).toBe(cut);
  expect(decimal(value).timesFraction('2', '-3', PLACES, 'half_away_from_zero').toString()).toBe(rounded);
});
