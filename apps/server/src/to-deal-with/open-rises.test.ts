import { expect, test } from 'vitest';

import { type ReceiptRow, reviewedKeyOf, toOpenRise as findOpenRise } from './open-rises.ts';

let made = 0;
function receipt(cost: string, quantity: string, changes: Partial<ReceiptRow> = {}): ReceiptRow {
  made += 1;
  return { warehouseId: 'warehouse', stockItemId: 'chicken', receiptId: `receipt ${made}`, orderId: null, happenedAt: `2026-12-${10 + made}T09:00:00.000Z`, cost, quantity, isEarlier: false, ...changes };
}

/** The last one was reviewed at these prices. */
function toOpenRise(receipts: readonly ReceiptRow[], ...prices: readonly string[]) {
  const last = receipts.at(-1);
  return findOpenRise(receipts, new Map(last && prices.length > 0 ? [[reviewedKeyOf(last), prices]] : []));
}

test('tells the last receipt with its order, and how many belong to the rise since when', () => {
  const [first, second, third] = [receipt('3400', '10'), receipt('3860', '10', { orderId: 'an order' }), receipt('11580', '30', { orderId: 'another order' })];
  expect(toOpenRise([first, second, third])).toMatchObject({ warehouseId: 'warehouse', stockItemId: 'chicken', since: second.happenedAt, receipts: 2, lastReceiptId: third.receiptId, lastOrderId: 'another order' });
});

test('the comparison begins with the last receipt before the days that count', () => {
  const rise = toOpenRise([receipt('1200', '10', { isEarlier: true }), receipt('1500', '10')]);
  expect([rise?.earlierPrice, rise?.price, rise?.percent].map(String)).toEqual(['120', '150', '25']);
  expect(toOpenRise([receipt('1000', '10', { isEarlier: true })])).toBeUndefined();
});

test.each([
  ['at its price', '120', true],
  ['at its price, written in another way', '120.00', true],
  ['before its price was corrected', '125', false],
])('reviewed %s', (_what, price, isReviewed) => {
  expect(toOpenRise([receipt('1000', '10'), receipt('1200', '10')], price) === undefined).toBe(isReviewed);
});

test('of two reviews at two prices either counts, and a price that does not end is compared as it was told', () => {
  expect(toOpenRise([receipt('100', '3'), receipt('370', '3')], '120', '123.3333333333')).toBeUndefined();
});
