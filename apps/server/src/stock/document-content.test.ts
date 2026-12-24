import { expect, test } from 'vitest';

import { type DocumentBody, goodsReceiptSchema, toContent } from './document-body.ts';
import { type DocumentContent, isSameContent } from './document-content.ts';

const ANNA = '019b7000-0000-7000-8000-000000000501';
const PETR = '019b7000-0000-7000-8000-000000000502';
const CHICKEN = { stockItemId: '019b7000-0000-7000-8000-000000000601', quantity: '9.5', price: '360' };
const CREAM = { stockItemId: '019b7000-0000-7000-8000-000000000602', quantity: '1', price: '250' };
const RECEIPT: DocumentBody = {
  id: '4b3f5a52-61a7-4c55-9d5e-0c3c0f1f2a10',
  warehouseId: '019b7000-0000-7000-8000-000000000401',
  happenedAt: '2026-12-24T09:00:10.000Z',
  lines: [CHICKEN, CREAM],
};

/** The way of a request: from what the phone has sent to what is compared. */
function contentOf(changes: Partial<DocumentBody> = {}, authorId = ANNA, kind: DocumentContent['kind'] = 'goods_receipt'): DocumentContent {
  return toContent(kind, goodsReceiptSchema.parse({ ...RECEIPT, ...changes }), authorId);
}

test.each<[string, Partial<DocumentBody>]>([
  ['the same text', {}],
  ['zeros at the end', { lines: [{ ...CHICKEN, quantity: '9.500', price: '360.00' }, CREAM] }],
  ['zeros at the beginning', { lines: [{ ...CHICKEN, quantity: '09.5' }, CREAM] }],
  ['a moment without milliseconds', { happenedAt: '2026-12-24T09:00:10Z' }],
  ['the same moment in Moscow', { happenedAt: '2026-12-24T12:00:10.000+03:00' }],
  ['ids in capital letters', { warehouseId: RECEIPT.warehouseId.toUpperCase() }],
])('%s is the same content', (_what, changes) => {
  expect(isSameContent(contentOf(), contentOf(changes))).toBe(true);
});

test.each<[string, Partial<DocumentBody>]>([
  ['a gram more', { lines: [{ ...CHICKEN, quantity: '9.501' }, CREAM] }],
  ['a kopeck more', { lines: [{ ...CHICKEN, price: '360.01' }, CREAM] }],
  ['another item', { lines: [{ ...CHICKEN, stockItemId: CREAM.stockItemId }, CREAM] }],
  ['one line less', { lines: [CHICKEN] }],
  ['one line more', { lines: [CHICKEN, CREAM, CREAM] }],
  ['another order of the lines', { lines: [CREAM, CHICKEN] }],
  ['another warehouse', { warehouseId: '019b7000-0000-7000-8000-000000000402' }],
  ['a second later', { happenedAt: '2026-12-24T09:00:11.000Z' }],
])('%s is another content', (_what, changes) => {
  expect(isSameContent(contentOf(), contentOf(changes))).toBe(false);
});

test('another person or another kind of document is another content', () => {
  expect(isSameContent(contentOf(), contentOf({}, PETR))).toBe(false);
  expect(isSameContent(contentOf(), contentOf({}, ANNA, 'stocktake'))).toBe(false);
});
