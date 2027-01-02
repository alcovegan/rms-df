import type { AccessLevel } from '@rms/domain';
import { describe, expect, test } from 'vitest';

import { askChoices, askClock, askStock, isComplete, mayUse, type Warehouse } from './ask-stock.ts';
import { KEEPING, ORDERING, RECEIVING } from './warehouse-uses.ts';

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

  test('of a group from an earlier version: nothing can be recorded without items', async () => {
    expect(await askStock(serverWith({ ...answers, '/api/stock-items': { stockItems: [] } }), 'pizza')).toMatchObject({ data: { isGroupComplete: false } });
  });

  test('a stock with something in it is shown without any more questions', async () => {
    const { '/api/stock-items': _items, ...rest } = answers;

    expect(await askStock(serverWith(rest), 'sushi')).toMatchObject({ data: { items: [ROW], isGroupComplete: true } });
  });

  test('a database that goes away between the two questions', async () => {
    expect(await askStock(serverWith({ ...answers, '/api/warehouses/pizza/stock': databaseDown() }), 'pizza')).toEqual({
      state: 'database-down',
    });
  });
});

describe('a warehouse says what may be done with it', () => {
  const levels = (stock: AccessLevel, goods_receipts: AccessLevel) => ({ venueId: null, levels: { stock, goods_receipts, purchase_orders: 'none' as const } });
  const [OWN, FOREIGN] = [{ ...SUSHI, ...levels('decides', 'decides') }, { ...PIZZA, ...levels('none', 'decides') }];
  const answers = { '/api/warehouses': { warehouses: [FOREIGN, OWN] }, '/api/warehouses/sushi/stock': { items: [ROW] } };

  test('one whose stock is closed is not in the choice of «Склад», and named in the address it is like an unknown one', async () => {
    expect(await askStock(serverWith(answers), FOREIGN.id)).toMatchObject({ data: { warehouses: [{ id: OWN.id }], warehouseId: OWN.id } });
  });

  test('each form offers only those where the person may do just this', () => {
    expect([RECEIVING, KEEPING, ORDERING].map((use) => [FOREIGN, OWN].filter((one) => mayUse(one, use)).map(({ id }) => id))).toEqual([['pizza', 'sushi'], ['sushi'], []]);
  });

  test('one from an older server may be chosen everywhere, and the server decides', () => {
    const fromBefore: Warehouse = PIZZA;
    expect([RECEIVING, KEEPING, ORDERING].every((use) => mayUse(fromBefore, use))).toBe(true);
  });
});

describe('what a document is put together from', () => {
  const answers = {
    '/api/warehouses': { warehouses: [PIZZA] },
    '/api/stock-items': { stockItems: [{ id: 'chicken', name: 'Куриное филе', unit: 'kg' }] },
  };

  test('comes together or not at all', async () => {
    expect(await askChoices(serverWith(answers))).toMatchObject({ state: 'answered', data: { warehouses: [PIZZA], stockItems: [{ id: 'chicken' }] } });
    expect(await askChoices(serverWith({ ...answers, '/api/stock-items': databaseDown() }))).toEqual({ state: 'database-down' });
  });

  test.each(['warehouses', 'stockItems'])('is not enough without %s', (part) => {
    const choices = { warehouses: [PIZZA], stockItems: [{ id: 'chicken', name: 'Куриное филе', unit: 'kg' as const }] };

    expect(isComplete(choices)).toBe(true);
    expect(isComplete({ ...choices, [part]: [] })).toBe(false);
  });
});

test('the time of the database comes as it is, or not at all', async () => {
  const now = '2026-12-24T12:00:00.200Z';

  expect(await askClock(serverWith({ '/api/clock': { now } }))).toEqual({ state: 'answered', data: { now } });
  expect(await askClock(serverWith({ '/api/clock': databaseDown() }))).toEqual({ state: 'database-down' });
});
