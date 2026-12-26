import { describe, expect, test } from 'vitest';

import { type Order, type OrderLine, orderSchema } from './ask-orders.ts';
import { describeLine, describeNotOrdered, describeOrderSum, findLacking, hasCome, isAsAgreed } from './differences.ts';

type Price = readonly [price: string, quantity: string, priceDifference: string];

function line(quantityDifference: string | null, prices: readonly Price[], overpaid: string | null, unit = 'kg') {
  return {
    stockItemId: 'chicken',
    name: 'Куриное филе',
    unit,
    quantity: '10',
    agreedPrice: '350',
    received: prices.length === 0 ? '0' : '9.5',
    quantityDifference,
    prices: prices.map(([price, quantity, priceDifference]) => ({ price, quantity, priceDifference })),
    overpaid,
  };
}
function orderOf(changes: object): Order {
  return orderSchema.parse({
    id: 'order',
    at: '2026-12-24T09:00:00.000Z',
    userName: 'Анна Волкова',
    supplier: { id: 'farm', name: 'Ферма' },
    warehouse: { id: 'pizza', name: 'Склад' },
    state: 'received',
    lines: [],
    notOrdered: [],
    overpaid: '0',
    receipts: [],
    ...changes,
  });
}
function parsed(one: ReturnType<typeof line>): OrderLine {
  const [found] = orderOf({ lines: [one] }).lines;
  if (!found) throw new Error('The order has a line');
  return found;
}
/** Spaces inside a number cannot be told from the others by the eye. */
const wordsOf = (differences: readonly { readonly text: string }[]) => differences.map(({ text }) => text.replaceAll(/\s/g, ' '));
const said = (...args: Parameters<typeof line>) => wordsOf(describeLine(parsed(line(...args))));

describe('an ordered item', () => {
  test('scenario S1: less and dearer, with the money', () => {
    expect(said('-0.5', [['360', '9.5', '10']], '95')).toEqual(['Привезли на 0,5 кг меньше', 'Дороже на 10 ₽ за кг, всего на 95 ₽']);
  });

  test('more and cheaper', () => {
    expect(said('2.5', [['349.5', '12.5', '-0.5']], '-6.25')).toEqual(['Привезли на 2,5 кг больше', 'Дешевле на 0,50 ₽ за кг, всего на 6,25 ₽']);
  });

  test('nothing has come: neither less nor any price', () => {
    expect(said('-10', [], '0')).toEqual(['Не привезли']);
  });

  test('exactly as agreed there is nothing to say', () => {
    expect(said('0', [['350', '10', '0']], '0')).toEqual([]);
  });

  test('while the order waits nothing is compared', () => {
    expect(said(null, [], null)).toEqual([]);
  });

  test('two other prices: a sentence for each with its quantity, and then the sum', () => {
    expect(said('200', [['11.5', '1000', '-0.5'], ['14', '200', '2']], '-100', 'piece')).toEqual([
      'Привезли на 200 шт больше',
      'Дешевле на 0,50 ₽ за штуку: 1 000 шт по 11,50 ₽',
      'Дороже на 2 ₽ за штуку: 200 шт по 14 ₽',
      'Вместе дешевле, всего на 100 ₽',
    ]);
  });

  test('a part came at the agreed price: the money stays with the only other one', () => {
    expect(said('0', [['350', '5', '0'], ['360', '5', '10']], '50')).toEqual(['Дороже на 10 ₽ за кг: 5 кг по 360 ₽, всего на 50 ₽']);
  });

  test('dearer and cheaper by the same sum', () => {
    expect(said('0', [['340', '5', '-10'], ['360', '5', '10']], '0').at(-1)).toBe('Вместе вышла та же сумма, что по договорным ценам');
  });

  test('two other prices that make less than a kopeck together: the sentences of the prices are enough', () => {
    expect(said('0', [['349.99', '0.1', '-0.01'], ['350.02', '0.1', '0.02']], '0.001')).toHaveLength(2);
  });

  test.each([['0.001', 'Дороже на 0,01 ₽ за кг, всего меньше чем на копейку'], ['0.005', 'Дороже на 0,01 ₽ за кг, всего на 0,01 ₽']])('%s roubles are not nothing', (overpaid, expected) => {
    expect(said('0', [['350.01', '0.1', '0.01']], overpaid)).toEqual([expected]);
  });
});

test('what nobody has ordered is named with its quantity and every price', () => {
  const [garlic] = orderOf({
    notOrdered: [{ stockItemId: 'garlic', name: 'Чеснок', unit: 'kg', received: '1.75', prices: [{ price: '200', quantity: '1.25' }, { price: '210', quantity: '0.5' }] }],
  }).notOrdered;
  if (!garlic) throw new Error('Garlic has come');

  expect(wordsOf([describeNotOrdered(garlic)])).toEqual(['Не заказывали, а привезли 1,75 кг: 1,25 кг по 200 ₽, 0,5 кг по 210 ₽']);
});

test('what nobody has ordered at one price is named once', () => {
  const [flour] = orderOf({ notOrdered: [{ stockItemId: 'flour', name: 'Мука', unit: 'kg', received: '25', prices: [{ price: '45.5', quantity: '25' }] }] }).notOrdered;
  if (!flour) throw new Error('Flour has come');

  expect(wordsOf([describeNotOrdered(flour)])).toEqual(['Не заказывали, а привезли 25 кг по 45,50 ₽']);
});

test('what is still lacking, and whether a part of it is here', () => {
  const [part, nothing, all, waiting] = [line('-0.5', [['350', '9.5', '0']], '0'), line('-10', [], '0'), line('2', [['350', '12', '0']], '0'), line(null, [], null)].map(parsed);
  if (!part || !nothing || !all || !waiting) throw new Error('There are four lines');

  expect(findLacking([part, nothing, all, waiting])).toEqual([part, nothing, waiting]);
  expect([part, nothing, waiting].map(hasCome)).toEqual([true, false, false]);
});

describe('the whole order', () => {
  const agreed = line('0', [['350', '10', '0']], '0');
  const dearer = line('0', [['360', '10', '10']], '100');

  test.each<[string, object, boolean]>([
    ['everything has come at the agreed price', { lines: [agreed] }, true],
    ['one item is dearer', { lines: [agreed, dearer] }, false],
    ['one item has not come', { lines: [agreed, line('-10', [], '0')] }, false],
    ['dearer and cheaper by the same sum', { lines: [line('0', [['340', '5', '-10'], ['360', '5', '10']], '0')] }, false],
    ['something else came too', { lines: [agreed], notOrdered: [{ stockItemId: 'garlic', name: 'Чеснок', unit: 'kg', received: '1', prices: [] }] }, false],
    ['it still waits', { state: 'waiting', lines: [line(null, [], null)] }, false],
  ])('%s', (_what, changes, expected) => {
    expect(isAsAgreed(orderOf(changes))).toBe(expected);
  });

  test('the sum is told only if it adds up something: one item has said it already', () => {
    const cheaper = line('0', [['340', '10', '-10']], '-150');
    const sumOf = (changes: object) => describeOrderSum(orderOf(changes))?.replaceAll(/\s/g, ' ');

    expect(sumOf({ lines: [agreed, dearer], overpaid: '100' })).toBeUndefined();
    expect(sumOf({ lines: [cheaper, dearer], overpaid: '-50' })).toBe('За привезённое по заказу вышло на 50 ₽ меньше, чем по договорным ценам');
    expect(sumOf({ lines: [dearer, dearer], overpaid: '200' })).toBe('За привезённое по заказу вышло на 200 ₽ больше, чем по договорным ценам');
    expect(sumOf({ lines: [cheaper, dearer], overpaid: '0' })).toBe('За привезённое по заказу вышла та же сумма, что по договорным ценам');
    expect(sumOf({ lines: [dearer, dearer], overpaid: '0.002' }), 'less than a kopeck').toBeUndefined();
  });
});
