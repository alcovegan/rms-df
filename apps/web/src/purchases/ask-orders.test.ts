import { expect, test, vi } from 'vitest';

import { askOrdersWith, orderSchema, pauseOfOrders } from './ask-orders.ts';

function order(id: string) {
  const person = { id: 'any', name: 'any' };
  return { id, at: '2026-12-24T09:00:00.000Z', userName: 'Анна', supplier: person, warehouse: person, state: 'waiting', lines: [], notOrdered: [], overpaid: null, receipts: [] };
}
/** The list has only the first order. By its id the server also knows the second one. */
const request = vi.fn<typeof fetch>().mockImplementation(async (url) => {
  if (url === '/api/purchase-orders') return Response.json({ orders: [order('first')] });
  return url === '/api/purchase-orders/second' ? Response.json(order('second')) : Response.json({ error: 'not_found' }, { status: 404 });
});
const idsWith = async (orderId: string) => {
  const answer = await askOrdersWith(request, orderId);
  return answer.state === 'answered' ? answer.data.orders.map(({ id }) => id) : answer.state;
};

test('the order of a form is there also if it has left the list since', async () => {
  expect(await idsWith('')).toEqual(['first']);
  expect(await idsWith('first')).toEqual(['first']);
  expect(await idsWith('second')).toEqual(['first', 'second']);
});

test('an order that nobody knows is no failure', async () => {
  expect(await idsWith('unknown')).toEqual(['first']);
});

test('the more orders there are, the less often the page asks for all of them', () => {
  const pauseOf = (count: number) => pauseOfOrders({ orders: Array.from({ length: count }, (_, index) => orderSchema.parse(order(String(index)))) });

  expect([0, 50, 51, 500, 501].map(pauseOf)).toEqual([3_000, 3_000, 6_000, 6_000, 30_000]);
});
