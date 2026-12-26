import { describe, expect, test } from 'vitest';

import { goodsReceiptSchema, toContent } from '../stock/document-body.ts';
import { isSameContent } from '../stock/document-content.ts';
import { isSameOrder, purchaseOrderSchema, toOrder } from './order-body.ts';
import { agreedPriceSchema, isSameAgreedPrice, toAgreedPrice } from './price-body.ts';

const ANNA = '019b7000-0000-7000-8000-000000000501';
const PETR = '019b7000-0000-7000-8000-000000000502';
const FARM = '019b7000-0000-7000-8000-000000000901';
const WHOLESALE = '019b7000-0000-7000-8000-000000000902';
const CHICKEN = '019b7000-0000-7000-8000-000000000601';
const EGG = '019b7000-0000-7000-8000-000000000603';
const PRICE = { id: '4b3f5a52-61a7-4c55-9d5e-0c3c0f1f2a10', supplierId: FARM, stockItemId: CHICKEN, price: '350.5', validFrom: '2026-01-01', validTo: '2026-12-31' };

describe('an agreed price sent again', () => {
  const contentOf = (changes: object = {}, author = ANNA) => toAgreedPrice(agreedPriceSchema.parse({ ...PRICE, ...changes }), author);

  test.each<[string, object]>([['the same text', {}], ['zeros at the end', { price: '350.50' }], ['ids in capital letters', { supplierId: FARM.toUpperCase() }]])('%s is the same', (_what, changes) => {
    expect(isSameAgreedPrice(contentOf(), contentOf(changes))).toBe(true);
  });

  test.each<[string, object]>([
    ['a kopeck more', { price: '350.51' }],
    ['another supplier', { supplierId: WHOLESALE }],
    ['another item', { stockItemId: EGG }],
    ['another first day', { validFrom: '2026-01-02' }],
    ['another last day', { validTo: '2026-12-30' }],
    ['no last day', { validTo: null }],
  ])('%s is another one', (_what, changes) => {
    expect(isSameAgreedPrice(contentOf(), contentOf(changes))).toBe(false);
  });

  test('another person is another content', () => {
    expect(isSameAgreedPrice(contentOf(), contentOf({}, PETR))).toBe(false);
  });
});

describe('an agreed price', () => {
  test.each<[string, object]>([
    ['for nothing', { price: '0.00' }],
    ['that ends before it begins', { validTo: '2025-12-31' }],
    ['on a day that does not exist', { validFrom: '2026-02-30' }],
    ['that does not say whether it ends', { validTo: undefined }],
  ])('%s is refused', (_what, changes) => {
    expect(agreedPriceSchema.safeParse({ ...PRICE, ...changes }).success).toBe(false);
  });

  test('may be for one day only', () => {
    expect(agreedPriceSchema.safeParse({ ...PRICE, validTo: PRICE.validFrom }).success).toBe(true);
  });
});

describe('an order sent again', () => {
  const LINE = { stockItemId: CHICKEN, quantity: '9.5', agreedPriceId: PRICE.id };
  const EGGS = { stockItemId: EGG, quantity: '30', agreedPriceId: '4b3f5a52-61a7-4c55-9d5e-0c3c0f1f2a11' };
  const ORDER = { id: '4b3f5a52-61a7-4c55-9d5e-0c3c0f1f2a12', supplierId: FARM, warehouseId: '019b7000-0000-7000-8000-000000000401', lines: [LINE, EGGS] };
  const contentOf = (changes: object = {}, author = ANNA) => toOrder(purchaseOrderSchema.parse({ ...ORDER, ...changes }), author);

  test('zeros at the end change nothing', () => {
    expect(isSameOrder(contentOf(), contentOf({ lines: [{ ...LINE, quantity: '9.500' }, EGGS] }))).toBe(true);
  });

  test.each<[string, object]>([
    ['a gram more', { lines: [{ ...LINE, quantity: '9.501' }, EGGS] }],
    ['another seen price', { lines: [{ ...LINE, agreedPriceId: EGGS.agreedPriceId }, EGGS] }],
    ['one line less', { lines: [LINE] }],
    ['another order of the lines', { lines: [EGGS, LINE] }],
    ['another supplier', { supplierId: WHOLESALE }],
    ['another warehouse', { warehouseId: '019b7000-0000-7000-8000-000000000402' }],
  ])('%s is another one', (_what, changes) => {
    expect(isSameOrder(contentOf(), contentOf(changes))).toBe(false);
  });

  test('another person is another content', () => {
    expect(isSameOrder(contentOf(), contentOf({}, PETR))).toBe(false);
  });

  test('with one item twice it is refused', () => {
    expect(purchaseOrderSchema.safeParse({ ...ORDER, lines: [LINE, { ...LINE, stockItemId: CHICKEN.toUpperCase() }] }).success).toBe(false);
  });
});

describe('a receipt sent again', () => {
  const ORDER_ID = '4b3f5a52-61a7-4c55-9d5e-0c3c0f1f2a12';
  const contentOf = (order: object = {}) =>
    toContent(
      'goods_receipt',
      goodsReceiptSchema.parse({ id: PRICE.id, warehouseId: '019b7000-0000-7000-8000-000000000401', happenedAt: '2026-12-24T09:00:10.000Z', lines: [{ stockItemId: CHICKEN, quantity: '9.5', price: '360' }], ...order }),
      ANNA,
    );

  test('has to name the same order', () => {
    expect(isSameContent(contentOf({ purchaseOrderId: ORDER_ID }), contentOf({ purchaseOrderId: ORDER_ID }))).toBe(true);
    expect(isSameContent(contentOf({ purchaseOrderId: ORDER_ID }), contentOf({ purchaseOrderId: PRICE.id }))).toBe(false);
    expect(isSameContent(contentOf({ purchaseOrderId: ORDER_ID }), contentOf())).toBe(false);
  });

  test('from before the orders is the same one, although nobody was asked about an order then', () => {
    const { purchase, ...old } = contentOf();
    expect(purchase, 'now it says that there is none').toEqual({ orderId: null });
    expect(isSameContent(old, contentOf())).toBe(true);
  });
});
