import { decimal } from '@rms/domain';
import { expect, test } from 'vitest';

import { isAsSeen, isSameRiseReview, riseReviewSchema, toRiseReview } from './rise-review-body.ts';

const [ANNA, OLGA] = ['019b7000-0000-7000-8000-000000000501', '019b7000-0000-7000-8000-000000000502'];
const WAREHOUSE = '019b7000-0000-7000-8000-000000000401';
const [FIRST, SECOND] = ['4b3f5a52-61a7-4c55-9d5e-0c3c0f1f2a10', '4b3f5a52-61a7-4c55-9d5e-0c3c0f1f2a12'];
const [OIL, SALT] = ['019b7000-0000-7000-8000-00000000060a', '019b7000-0000-7000-8000-000000000602'];
const OF_OIL = { warehouseId: WAREHOUSE, stockItemId: OIL, lastReceiptId: FIRST, price: '386' };
const OF_SALT = { ...OF_OIL, stockItemId: SALT, price: '12.5' };
const review = (priceRises: readonly object[], author = ANNA) => toRiseReview(riseReviewSchema.parse({ id: '7e1b1a34-6a0c-4f4e-8d7e-1c1c0f1f2a11', priceRises }), author);

test('the same rises in another order and written in another way are the same review', () => {
  expect(isSameRiseReview(review([OF_OIL, OF_SALT]), review([OF_SALT, { ...OF_OIL, price: '386.00' }]))).toBe(true);
});

test.each([
  ['another person', review([OF_OIL, OF_SALT], OLGA)],
  ['one less', review([OF_OIL])],
  ['another price', review([OF_OIL, { ...OF_SALT, price: '12.5000000001' }])],
  ['another receipt', review([OF_OIL, { ...OF_SALT, lastReceiptId: SECOND }])],
  ['another warehouse', review([OF_OIL, { ...OF_SALT, warehouseId: SECOND }])],
])('%s: another one', (_what, other) => {
  expect(isSameRiseReview(review([OF_OIL, OF_SALT]), other)).toBe(false);
});

test.each([
  ['nothing', []],
  ['one item twice, once in capital letters and with another receipt', [OF_OIL, { ...OF_OIL, stockItemId: OIL.toUpperCase(), lastReceiptId: SECOND }]],
  ['a price with a comma', [{ ...OF_OIL, price: '386,0' }]],
  ['a price below zero', [{ ...OF_OIL, price: '-1' }]],
  ['a number of JSON', [{ ...OF_OIL, price: 386 }]],
  ['a sum that is no exact number', [{ ...OF_OIL, extraCost: 'много' }]],
])('%s is no review', (_what, priceRises) => {
  expect(() => review(priceRises)).toThrow(/priceRises/);
});

test('one item in two warehouses goes in one review', () => {
  expect(review([OF_OIL, { ...OF_OIL, warehouseId: SECOND }]).priceRises).toHaveLength(2);
});

test('a rise is as somebody has seen it if its receipt, its price and the sum are the same', () => {
  const seenAs = (changes: object) => {
    const [seen] = review([{ ...OF_OIL, ...changes }]).priceRises;
    if (!seen) throw new Error('One of them');
    return isAsSeen({ warehouseId: WAREHOUSE, stockItemId: OIL, lastReceiptId: FIRST, price: decimal('386'), extraCost: decimal('1748') }, seen);
  };
  expect([seenAs({}), seenAs({ extraCost: '1748' }), seenAs({ extraCost: '1748.00' })]).toEqual([true, true, true]);
  expect([seenAs({ extraCost: '1748.0000000000001' }), seenAs({ extraCost: '86700' }), seenAs({ price: '387', extraCost: '1748' }), seenAs({ lastReceiptId: SECOND })]).toEqual([false, false, false, false]);
});

test('what was seen is no part of the comparison with the same review sent again', () => {
  expect(isSameRiseReview(review([{ ...OF_OIL, extraCost: '1748' }]), review([OF_OIL]))).toBe(true);
});
