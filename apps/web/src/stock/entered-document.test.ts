import { describe, expect, test } from 'vitest';

import type { Choices } from './ask-stock.ts';
import {
  type EnteredDocument,
  type EnteredLine,
  findForeignWarehouse,
  findMistakes,
  quantityBefore,
  sumOfDocument,
  toDocumentBody,
} from './entered-document.ts';

const CHOICES: Choices = {
  users: [{ id: 'anna', name: 'Анна Волкова', position: 'управляющий' }],
  warehouses: [{ id: 'pizza', name: 'Склад пиццы на Речной', venueName: 'Пицца на Речной' }],
  stockItems: [
    { id: 'chicken', name: 'Куриное филе', unit: 'kg' },
    { id: 'egg', name: 'Яйцо', unit: 'piece' },
  ],
};

function line(changes: Partial<EnteredLine> = {}): EnteredLine {
  return { key: '1', stockItemId: 'chicken', quantity: '9,5', price: '360', ...changes };
}
function entered(...lines: EnteredLine[]): EnteredDocument {
  return { userId: 'anna', warehouseId: 'pizza', lines };
}

test('a receipt without mistakes', () => {
  const receipt = entered(line(), line({ price: '362,50' }));

  expect(findMistakes('goods_receipt', receipt, CHOICES)).toEqual({
    isUserMissing: false,
    isWarehouseMissing: false,
    lines: [{}, {}],
    count: 0,
  });
});

test('nothing is filled in: every field has its mistake', () => {
  const empty = { userId: '', warehouseId: '', lines: [line({ stockItemId: '', quantity: '', price: '' })] };

  expect(findMistakes('goods_receipt', empty, CHOICES)).toEqual({
    isUserMissing: true,
    isWarehouseMissing: true,
    lines: [{ stockItemId: 'missing', quantity: 'missing', price: 'missing' }],
    count: 5,
  });
});

test('what has disappeared from the lists has to be chosen again', () => {
  const old = { ...entered(line({ stockItemId: 'gone' })), userId: 'gone', warehouseId: 'gone' };

  expect(findMistakes('goods_receipt', old, CHOICES)).toMatchObject({ isUserMissing: true, isWarehouseMissing: true, count: 3 });
});

test('zero and an item that stands twice: differently for a receipt and for an opening balance', () => {
  const twice = entered(line({ quantity: '0' }), line());

  expect(findMistakes('goods_receipt', twice, CHOICES).lines).toEqual([{ quantity: 'zero' }, {}]);
  expect(findMistakes('stocktake', twice, CHOICES).lines).toEqual([{}, { stockItemId: 'repeated' }]);
});

describe('a draft and the warehouse that is chosen now', () => {
  const pizza = { id: 'pizza', name: 'Склад пиццы на Речной', venueName: 'Пицца на Речной' };
  const sushi = { id: 'sushi', name: 'Склад суши на Речной', venueName: 'Суши на Речной' };
  const empty = line({ stockItemId: '', quantity: '', price: ' ' });

  test('another one: a person has to know which one the draft is for', () => {
    expect(findForeignWarehouse(entered(empty, line()), [pizza, sushi], 'sushi')).toEqual(pizza);
  });

  test.each<[string, EnteredDocument, string | undefined]>([
    ['the same one', entered(line()), 'pizza'],
    ['nothing is written yet, so it is not a draft', entered(empty), 'sushi'],
    ['the draft has no warehouse yet', { ...entered(line()), warehouseId: '' }, 'sushi'],
    ['the one of the draft is gone, which its field tells', { ...entered(line()), warehouseId: 'closed' }, 'sushi'],
    ['none has ever been chosen', entered(line()), undefined],
    ['the chosen one is gone', entered(line()), 'closed'],
  ])('%s: nothing to say', (_what, draft, chosenId) => {
    expect(findForeignWarehouse(draft, [pizza, sushi], chosenId)).toBeUndefined();
  });
});

describe('numbers', () => {
  test.each(['9,5', '9.5', ' 9,5 '])('"%s" is nine and a half', (quantity) => {
    const receipt = entered(line({ quantity }));

    expect(findMistakes('goods_receipt', receipt, CHOICES).count).toBe(0);
    expect(toDocumentBody('id', 'moment', receipt).lines).toEqual([{ stockItemId: 'chicken', quantity: '9.5', price: '360' }]);
  });

  test.each(['9,5,1', '9,', '1 000', '1e3', 'abc'])('"%s" is not a number', (quantity) => {
    expect(findMistakes('goods_receipt', entered(line({ quantity })), CHOICES).lines).toEqual([{ quantity: 'not_a_number' }]);
  });
});

test('the sum is exact and leaves out what cannot be counted yet', () => {
  const lines = [line({ price: '360,5' }), line({ quantity: '0.125', price: '340.04' }), line({ price: '' }), line({ quantity: '-1' })];

  // 9.5 x 360.5 + 0.125 x 340.04
  expect(sumOfDocument('goods_receipt', lines).toString()).toBe('3467.255');
});

test('the stock before a receipt is counted back over all of its lines', () => {
  const lines = ['4.5', '5'].map((quantity) => ({ stockItemId: 'chicken', quantity, price: '360' }));
  const body = { id: 'id', warehouseId: 'pizza', happenedAt: 'moment', lines: [...lines, { stockItemId: 'egg', quantity: '30', price: '12' }] };

  expect(quantityBefore(body, { stockItemId: 'chicken', quantity: '14.5' }).toString()).toBe('5');
});
