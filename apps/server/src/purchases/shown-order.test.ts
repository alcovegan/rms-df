import { expect, test } from 'vitest';

import { describeOrder, type StoredOrder, type StoredReceipt } from './shown-order.ts';

const CHICKEN = { stockItemId: 'chicken', name: 'Куриное филе', unit: 'kg' } as const;
const EGG = { stockItemId: 'egg', name: 'Яйцо', unit: 'piece' } as const;
const GARLIC = { stockItemId: 'garlic', name: 'Чеснок', unit: 'kg' } as const;
const ORDER: StoredOrder = {
  id: 'order',
  at: '2026-12-24T09:00:00.000Z',
  userName: 'Анна Волкова',
  supplier: { id: 'farm', name: 'Ферма' },
  warehouse: { id: 'pizza', name: 'Склад пиццы' },
  lines: [{ ...EGG, quantity: '30', agreedPrice: '12' }, { ...CHICKEN, quantity: '10.000', agreedPrice: '350.00' }],
  receipts: [],
};

function receipt(documentId: string, happenedAt: string, recordingOrder: number, lines: StoredReceipt['lines']): StoredReceipt {
  return { documentId, happenedAt: new Date(happenedAt), recordingOrder, userName: 'Пётр Лебедев', lines };
}

test('an order that waits is not compared: nothing would look like a delivery without goods', () => {
  expect(describeOrder(ORDER)).toMatchObject({
    state: 'waiting',
    overpaid: null,
    receipts: [],
    notOrdered: [],
    lines: [
      { stockItemId: 'egg', received: '0', quantityDifference: null, prices: [], overpaid: null },
      { stockItemId: 'chicken', quantity: '10', agreedPrice: '350', received: '0', quantityDifference: null },
    ],
  });
});

test('receipts are added up in the order in which the goods came, whatever was written down first', () => {
  const late = receipt('late', '2026-12-25T09:00:00.000Z', 1, [{ ...CHICKEN, quantity: '4', price: '360' }]);
  const second = receipt('second', '2026-12-24T12:00:00.000Z', 3, [{ ...CHICKEN, quantity: '1', price: '350' }]);
  const first = receipt('first', '2026-12-24T12:00:00.000Z', 2, [{ ...GARLIC, quantity: '0.5', price: '200' }, { ...CHICKEN, quantity: '4.5', price: '355' }]);

  const shown = describeOrder({ ...ORDER, receipts: [late, second, first] });

  expect(shown.receipts.map(({ documentId }) => documentId)).toEqual(['first', 'second', 'late']);
  // 4.5 x 5 + 4 x 10
  expect(shown).toMatchObject({
    state: 'received',
    overpaid: '62.5',
    lines: [
      { stockItemId: 'egg', received: '0', quantityDifference: '-30', overpaid: '0' },
      { received: '9.5', quantityDifference: '-0.5', prices: [{ price: '355', priceDifference: '5' }, { price: '350', priceDifference: '0' }, { price: '360' }], overpaid: '62.5' },
    ],
    notOrdered: [{ name: 'Чеснок', unit: 'kg', received: '0.5', prices: [{ price: '200', quantity: '0.5' }] }],
  });
});
