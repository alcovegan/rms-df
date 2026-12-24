import { describe, expect, expectTypeOf, test } from 'vitest';

import { type Decimal, decimal, roundToKopecks } from './index.ts';

describe('arithmetic', () => {
  test('0.1 + 0.2 is exactly 0.3', () => {
    expect(decimal('0.1').plus('0.2').toString()).toBe('0.3');
  });

  test('takes both text and other decimals', () => {
    expect(decimal('10').minus(decimal('0.01')).toString()).toBe('9.99');
    expect(decimal('1.5').times('-2').toString()).toBe('-3');
    expect(decimal('7').dividedBy('2').toString()).toBe('3.5');
  });

  test('a large sum keeps all its decimal places', () => {
    expect(decimal('98765432109876543210').plus('0.1234567891').toString()).toBe('98765432109876543210.1234567891');
  });

  test('division keeps the digits that decide the last kopeck', () => {
    const averagePrice = decimal('5120').dividedBy('14.5');

    expect(averagePrice.toFixed(10)).toBe('353.1034482759');
    expect(roundToKopecks(averagePrice.times('5')).toFixed(2)).toBe('1765.52');
  });

  test.each(['0', '5', '-5'])('%s divided by zero is an error, for example a price of an empty stock', (dividend) => {
    expect(() => decimal(dividend).dividedBy('0')).toThrow(/division by zero/i);
    expect(() => decimal(dividend).dividedBy(decimal('-0'))).toThrow(/division by zero/i);
  });
});

describe('numbers of JavaScript, which are already inexact', () => {
  test('are refused by the types', () => {
    expectTypeOf(decimal).parameter(0).toEqualTypeOf<string>();
    expectTypeOf<Decimal['plus']>().parameter(0).toEqualTypeOf<Decimal | string>();
    expectTypeOf<Decimal['dividedBy']>().parameter(0).toEqualTypeOf<Decimal | string>();
  });

  test('are refused at run time too: data from outside may break the types', () => {
    const fromOutside = JSON.parse('0.1') as string;

    expect(() => decimal(fromOutside)).toThrow(/decimal number/);
    expect(() => decimal('1').plus(fromOutside)).toThrow(/decimal number/);
  });
});

test.each(['', 'abc', '12,5', 'NaN', 'Infinity', '0x10', '1e3', '1.', '.5', ' 1'])('refuses "%s"', (text) => {
  expect(() => decimal(text)).toThrow(/decimal number/);
});

describe('text', () => {
  test('is plain digits for very small and very large numbers', () => {
    expect(decimal('0.0000000001').toString()).toBe('0.0000000001');
    expect(decimal('1000000000000000000000000').toString()).toBe('1000000000000000000000000');
  });

  test('is what JSON gets, without loss', () => {
    expect(JSON.stringify({ price: decimal('353.1034482759') })).toBe('{"price":"353.1034482759"}');
  });

  test('shows as many places as asked for and rounds a half away from zero', () => {
    expect(decimal('5').toFixed(2)).toBe('5.00');
    expect(decimal('-176.505').toFixed(2)).toBe('-176.51');
    expect(decimal('-0.004').toFixed(2)).toBe('0.00');
  });
});
