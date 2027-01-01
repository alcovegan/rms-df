import { describe, expect, test } from 'vitest';

import { askChoices, askClock, askStock, isComplete } from './ask-stock.ts';

const PIZZA = { id: 'pizza', name: 'Склад пиццы на Речной', venueName: 'Пицца на Речной' };
const SUSHI = { id: 'sushi', name: 'Склад суши на Речной', venueName: null };
const ROW = { stockItemId: 'chicken', name: 'Куриное филе', unit: 'kg', quantity: '14.5', cost: '5120', averagePrice: null };

/** Answers by address. Everything else is not there. */
function serverWith(answers: Readonly<Record<string, unknown>>): typeof fetch {
  return async (input) => {
    const answer = typeof input === 'string' ? answers[input] : undefined;
    if (answer instanceof Response) return answer;
    return Response.json(answer ?? { error: 'not_found' }, { status: answer === undefined ? 404 : 200 });
  };
}
const databaseDown = () => Response.json({ error: 'database_unavailable' }, { status: 503 });

describe('the stock', () => {
  const answers = {
    '/api/users': { users: [{ id: 'anna', name: 'Анна Волкова', position: 'управляющий' }] },
    '/api/stock-items': { stockItems: [{ id: 'chicken', name: 'Куриное филе', unit: 'kg' }] },
    '/api/warehouses': { warehouses: [PIZZA, SUSHI] },
    '/api/warehouses/pizza/stock': { items: [] },
    '/api/warehouses/sushi/stock': { items: [ROW] },
  };

  test('of the wanted warehouse', async () => {
    expect(await askStock(serverWith(answers), 'sushi')).toEqual({
      state: 'answered',
      data: { warehouses: [PIZZA, SUSHI], warehouseId: 'sushi', items: [ROW], isGroupComplete: true },
    });
  });

  test.each([undefined, 'closed-long-ago'])('of the first warehouse if %s was wanted', async (wanted) => {
    expect(await askStock(serverWith(answers), wanted)).toMatchObject({
      data: { warehouseId: 'pizza', items: [], isGroupComplete: true },
    });
  });

  test.each([
    ['sushi', 'pizza', 'sushi'],
    ['closed-long-ago', 'sushi', 'sushi'],
    ['closed-long-ago', 'gone-too', 'pizza'],
  ])('an address that names %s is followed if it can be, otherwise it is as without one: %s', async (inAddress, chosen, shown) => {
    expect(await askStock(serverWith(answers), inAddress, chosen)).toMatchObject({ data: { warehouseId: shown } });
  });

  test('without any warehouse there is nothing to ask about', async () => {
    const answer = await askStock(serverWith({ '/api/warehouses': { warehouses: [] } }), 'pizza');

    expect(answer).toEqual({ state: 'answered', data: { warehouses: [], warehouseId: undefined, items: [], isGroupComplete: false } });
  });

  test.each(['/api/users', '/api/stock-items'])('of a group from an earlier version: nothing can be recorded without %s', async (address) => {
    const nobody = { users: [], stockItems: [] };

    expect(await askStock(serverWith({ ...answers, [address]: nobody }), 'pizza')).toMatchObject({ data: { isGroupComplete: false } });
  });

  test('a stock with something in it is shown without any more questions', async () => {
    const { '/api/users': _users, '/api/stock-items': _items, ...rest } = answers;

    expect(await askStock(serverWith(rest), 'sushi')).toMatchObject({ data: { items: [ROW], isGroupComplete: true } });
  });

  test('a database that goes away between the two questions', async () => {
    expect(await askStock(serverWith({ ...answers, '/api/warehouses/pizza/stock': databaseDown() }), 'pizza')).toEqual({
      state: 'database-down',
    });
  });
});

describe('what a document is put together from', () => {
  const answers = {
    '/api/users': { users: [{ id: 'anna', name: 'Анна Волкова', position: 'управляющий' }] },
    '/api/warehouses': { warehouses: [PIZZA] },
    '/api/stock-items': { stockItems: [{ id: 'chicken', name: 'Куриное филе', unit: 'kg' }] },
  };

  test('comes together or not at all', async () => {
    expect(await askChoices(serverWith(answers))).toMatchObject({ state: 'answered', data: { users: [{ id: 'anna' }] } });
    expect(await askChoices(serverWith({ ...answers, '/api/stock-items': databaseDown() }))).toEqual({ state: 'database-down' });
  });

  test.each(['users', 'warehouses', 'stockItems'])('is not enough without %s', (part) => {
    const choices = { ...answers['/api/users'], warehouses: [PIZZA], stockItems: [{ id: 'chicken', name: 'Куриное филе', unit: 'kg' as const }] };

    expect(isComplete(choices)).toBe(true);
    expect(isComplete({ ...choices, [part]: [] })).toBe(false);
  });
});

test('the time of the database comes as it is, or not at all', async () => {
  const now = '2026-12-24T12:00:00.200Z';

  expect(await askClock(serverWith({ '/api/clock': { now } }))).toEqual({ state: 'answered', data: { now } });
  expect(await askClock(serverWith({ '/api/clock': databaseDown() }))).toEqual({ state: 'database-down' });
});
