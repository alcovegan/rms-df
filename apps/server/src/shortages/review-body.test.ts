import { expect, test } from 'vitest';

import { isSameReview, shortageReviewSchema, toReview } from './review-body.ts';

const [ANNA, OLGA] = ['019b7000-0000-7000-8000-000000000501', '019b7000-0000-7000-8000-000000000502'];
const COUNT = '4b3f5a52-61a7-4c55-9d5e-0c3c0f1f2a10';
const [OIL, SALT] = ['019b7000-0000-7000-8000-000000000601', '019b7000-0000-7000-8000-000000000602'];
const OF_OIL = { countId: COUNT, stockItemId: OIL, quantity: '0.8' };
const OF_SALT = { countId: COUNT, stockItemId: SALT, quantity: '2' };
const review = (shortages: readonly object[], author = ANNA) => toReview(shortageReviewSchema.parse({ id: '7e1b1a34-6a0c-4f4e-8d7e-1c1c0f1f2a11', shortages }), author);

test('the same shortages in another order and written in another way are the same review', () => {
  expect(isSameReview(review([OF_OIL, OF_SALT]), review([OF_SALT, { ...OF_OIL, quantity: '0.80' }]))).toBe(true);
});

test.each([
  ['another person', review([OF_OIL, OF_SALT], OLGA)],
  ['one less', review([OF_OIL])],
  ['another quantity', review([OF_OIL, { ...OF_SALT, quantity: '2.0000000001' }])],
  ['another item', review([OF_OIL, { ...OF_SALT, stockItemId: ANNA }])],
])('%s: another one', (_what, other) => {
  expect(isSameReview(review([OF_OIL, OF_SALT]), other)).toBe(false);
});

test.each([
  ['nothing', []],
  ['one of them twice, once in capital letters', [OF_OIL, { ...OF_OIL, countId: COUNT.toUpperCase(), quantity: '1' }]],
  ['a quantity with a comma', [{ ...OF_OIL, quantity: '0,8' }]],
  ['a number of JSON', [{ ...OF_OIL, quantity: 0.8 }]],
])('%s is no review', (_what, shortages) => {
  expect(() => review(shortages)).toThrow(/shortages/);
});
