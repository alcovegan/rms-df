import { expect, test } from 'vitest';

import { type Order, orderSchema } from './ask-orders.ts';
import { describeOrder, findOfferedOrders } from './order-choices.ts';

function orderOf(id: string, changes: object = {}): Order {
  const line = (name: string, quantity: string, unit = 'kg') => ({ stockItemId: name, name, unit, quantity, agreedPrice: '1', received: '0', quantityDifference: null, prices: [], overpaid: null });
  return orderSchema.parse({
    id,
    at: '2026-12-24T09:15:00.000Z',
    userName: 'Анна Волкова',
    supplier: { id: 'farm', name: 'Ферма' },
    warehouse: { id: 'pizza', name: 'Склад' },
    state: 'waiting',
    lines: [line('Куриное филе', '10'), line('Яйцо', '30', 'piece'), line('Масло', '2', 'l')],
    notOrdered: [],
    overpaid: null,
    receipts: [],
    ...changes,
  });
}

test('orders of one supplier are told apart by the day, the time and what is in them', () => {
  const minutes = String(new Date('2026-12-24T09:15:00.000Z').getMinutes()).padStart(2, '0');
  const shown = (now: string) => describeOrder(orderOf('one'), new Date(now)).replaceAll(/\s/g, ' ');

  expect(shown('2026-12-30T12:00:00.000Z')).toMatch(new RegExp(`^Ферма, 2[45] декабря, \\d\\d:${minutes}: Куриное филе 10 кг, Яйцо 30 шт и ещё 1$`));
  expect(shown('2026-12-24T09:20:00.000Z')).toMatch(/^Ферма, сегодня, /);
});

test('the name of an order that has come completely has an end too', () => {
  const [line] = orderOf('one').lines;
  const shown = describeOrder(orderOf('one', { state: 'received', lines: [{ ...line, received: '11', quantityDifference: '1', overpaid: '0' }] }), new Date('2026-12-30T12:00:00.000Z'));

  expect(shown).toMatch(/: всё уже привезли$/);
});

test('offered is what waits for the warehouse and the one that is chosen already', () => {
  const orders = [orderOf('here'), orderOf('elsewhere', { warehouse: { id: 'sushi', name: 'Другой' } }), orderOf('done', { state: 'received' }), orderOf('part', { state: 'received' })];

  expect(findOfferedOrders(orders, 'pizza', 'part').map(({ id }) => id)).toEqual(['here', 'part']);
  expect(findOfferedOrders(orders, '', '')).toEqual([]);
});
