import * as fc from 'fast-check';
import { describe, expect, test } from 'vitest';

import { decimal, roundToKopecks } from './index.ts';

describe('rounding to kopecks', () => {
  test.each([
    ['176.505', '176.51'],
    ['-176.505', '-176.51'],
    ['176.504999', '176.5'],
    ['-176.504999', '-176.5'],
    ['1.005', '1.01'],
    ['619.655172413793', '619.66'],
    ['10', '10'],
  ])('%s becomes %s', (exact, shown) => {
    expect(roundToKopecks(decimal(exact)).toString()).toBe(shown);
  });

  test('a small negative amount becomes plain zero, not "-0"', () => {
    expect(roundToKopecks(decimal('-0.004')).toString()).toBe('0');
  });

  /** The expected value is computed on whole numbers, independently of the decimal library. */
  test('agrees with integer arithmetic for any amount with ten decimal places', async () => {
    const unitsPerKopeck = 10n ** 8n;
    await fc.assert(
      fc.property(fc.bigInt({ min: -(10n ** 25n), max: 10n ** 25n }), (units) => {
        const magnitude = units < 0n ? -units : units;
        const kopecks = (magnitude + unitsPerKopeck / 2n) / unitsPerKopeck;
        const expected = units < 0n ? -kopecks : kopecks;

        const digits = magnitude.toString().padStart(11, '0');
        const amount = `${units < 0n ? '-' : ''}${digits.slice(0, -10)}.${digits.slice(-10)}`;

        const rounded = roundToKopecks(decimal(amount));

        expect(rounded.times('100').toString()).toBe(expected.toString());
      }),
    );
  });
});
