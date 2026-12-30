import * as fc from 'fast-check';
import { expect, test } from 'vitest';

import { calculations, decimal, findPriceRise, type ReceiptOfItem, receiptPriceOf } from './index.ts';

/** `340x10`: ten of them at 340. `120r`: one, and somebody has reviewed it. */
function came(...receipts: readonly string[]): ReceiptOfItem[] {
  return receipts.map((text) => {
    const [price = '', quantity = '1'] = text.replace('r', '').split('x');
    return { cost: decimal(price).times(quantity), quantity: decimal(quantity), isReviewed: text.endsWith('r') };
  });
}

function shown(...receipts: readonly string[]) {
  const rise = findPriceRise(came(...receipts));
  return rise && [rise.first, rise.earlierPrice, rise.price, rise.percent, rise.extraCost].map(String).join(' ');
}

test('chicken from 340 to 386: 38 kg of it have cost 1 748 more', () => {
  expect(shown('340x10', '386x38')).toBe('1 340 386 13.5 1748');
});

test.each([
  ['nothing has come', []],
  ['the first one', ['340']],
  ['exactly 10 % more', ['340', '374']],
  ['small steps', ['100', '109', '118', '128']],
  ['fallen to exactly 10 % above', ['100', '120', '110']],
  ['fallen, and then a small step', ['100', '120', '109', '115']],
  ['after something that came for nothing', ['0', '100']],
  ['reviewed', ['100', '120r']],
  ['two small steps after a review', ['100', '120r', '130', '140']],
])('no rise: %s', (_what, receipts) => {
  expect(shown(...receipts)).toBeUndefined();
});

test.each([
  ['a kopeck more than 10 %', ['340', '374.01'], '1 340 374.01 10 34.01'],
  ['dearer still inside of it: the beginning stays', ['100', '120x10', '118x5', '150x10'], '1 100 150 50 790'],
  ['fallen and dearer again', ['100', '120', '105', '120'], '3 105 120 14.3 15'],
  ['a large step after a review', ['100', '120r', '130', '145'], '3 130 145 11.5 15'],
  ['of two reviews the last one', ['100', '120r', '140r', '160'], '3 140 160 14.3 20'],
])('a rise: %s', (_what, receipts, expected) => {
  expect(shown(...receipts)).toBe(expected);
});

const paid = (cost: string, quantity: string): ReceiptOfItem => ({ cost: decimal(cost), quantity: decimal(quantity), isReviewed: false });

test('prices that do not end are compared exactly and shown cut', () => {
  expect(findPriceRise([paid('310', '3'), paid('341', '3')])).toBeUndefined();
  const rise = findPriceRise([paid('320', '3'), paid('370', '3')]);
  expect([rise?.earlierPrice, rise?.price, rise?.percent, rise?.extraCost].map(String)).toEqual(['106.6666666666', '123.3333333333', '15.6', '50']);
  expect(receiptPriceOf(paid('2', '3')).toString()).toBe('0.6666666666');
});

test('money that ends keeps all of its digits', () => {
  // 1 / 1024 = 0.0009765625, and 0.001 of something 1 rouble dearer than that.
  const rise = findPriceRise([paid('1', '1024'), paid('0.001', '0.001')]);
  expect(rise?.extraCost.toString()).toBe('0.0009990234375');
});

/** Prices in whole kopecks and whole quantities: everything about them can be said with numbers of JavaScript. */
const receipts = fc.array(
  fc.record({ kopecks: fc.oneof(fc.constantFrom(0, 100, 109, 110, 111, 120, 121, 122, 132, 133), fc.integer({ min: 1, max: 500 })), quantity: fc.integer({ min: 1, max: 9 }), isReviewed: fc.integer({ min: 0, max: 5 }).map((one) => one === 0) }),
  { maxLength: 9 },
);
type Given = typeof receipts extends fc.Arbitrary<infer T> ? T : never;

const isDearer = (now: number, earlier: number): boolean => earlier > 0 && now * 10 > earlier * 11;

/** By the words of the rule: the first beginning after the last review whose price has never come back since. */
function lookFor(given: Given): { readonly first: number; readonly extra: number } | undefined {
  const start = Math.max(given.findLastIndex(({ isReviewed }) => isReviewed), 0) + 1;
  const priceAt = (place: number): number => given[place]?.kopecks ?? 0;
  for (let first = start; first < given.length; first += 1) {
    const earlier = priceAt(first - 1);
    const own = given.slice(first);
    if (own.every(({ kopecks }) => isDearer(kopecks, earlier))) return { first, extra: own.reduce((sum, { kopecks, quantity }) => sum + (kopecks - earlier) * quantity, 0) };
  }
  return undefined;
}

test('whatever has come: the rise is the one that the rule describes', async () => {
  await fc.assert(
    fc.property(receipts, (given) => {
      const rise = findPriceRise(given.map(({ kopecks, quantity, isReviewed }) => ({ cost: decimal(String(kopecks * quantity)), quantity: decimal(String(quantity)), isReviewed })));
      expect(rise && { first: rise.first, extra: Number(rise.extraCost.toString()) }).toEqual(lookFor(given));
    }),
    { numRuns: 1_000 },
  );
});

test('price-rises by its name', () => {
  const receipt = (cost: string, quantity: string) => ({ cost, quantity, isReviewed: false });
  const calculate = calculations['price-rises'];
  expect(calculate?.({ receipts: [receipt('3400', '10'), receipt('14668', '38')] })).toEqual({ rise: { first: 1, earlierPrice: '340.00', price: '386.00', percent: '13.5', extraCost: '1748.00' } });
  expect(calculate?.({ receipts: [receipt('2', '3'), receipt('3.005', '3')] })).toEqual({ rise: { first: 1, earlierPrice: '0.67', price: '1.00', percent: '50.3', extraCost: '1.01' } });
  expect(calculate?.({ receipts: [] })).toEqual({ rise: null });
  expect(() => calculate?.({ receipts: [receipt('1', '0')] })).toThrow(/"quantity"/);
  expect(() => calculate?.({ receipts: [{ cost: '1', quantity: '1' }] })).toThrow(/"isReviewed"/);
});
