import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { z } from 'zod';

import type { App, KitchenOptions, StockOptions } from '../app.ts';
import { buildWholeApp } from '../test-support/whole-app.ts';
import type { SoldDish } from '../sales/shift-details.ts';
import { scopeOf, type SignedInUser, viewOf } from './identify-user.ts';
import type { StoredRole } from './stored-role.ts';
import { cookieOf } from './test-support/signed-in.ts';
import { createToken } from './token.ts';

const [RIVER, STATION] = ['019b7000-0000-7000-8000-000000010305', '019b7000-0000-7000-8000-000000010301'];
const ID = '4b3f5a52-61a7-4c55-9d5e-0c3c0f1f2a10';
const SESSION = createToken();
const MANAGER: StoredRole = { role: 'manager', wholeGroup: false, cities: [], venues: [{ id: RIVER, name: 'Самовар на Заречной' }], worksIn: [RIVER] };
const as = (role: StoredRole | null | undefined, changes: Partial<SignedInUser> = {}): SignedInUser => ({ id: ID, name: 'Дарья', position: 'повар', phone: null, isOwner: false, ...(role !== undefined && { role }), ...changes });

const notExpected = () => Promise.reject(new Error('The test does not expect this question'));
const KITCHEN: KitchenOptions = { readPreparations: notExpected, recordRecipe: notExpected, recordCooking: notExpected, correctPrices: notExpected, readDocument: notExpected };

let app: App | undefined;

afterEach(async () => {
  await app?.close();
  app = undefined;
});

async function start(user: SignedInUser, options: Parameters<typeof buildWholeApp>[1] = {}): Promise<App> {
  await app?.close();
  app = await buildWholeApp(new Map([[SESSION, user]]), options);
  return app;
}
const ask = async (server: App, url: string, method: 'GET' | 'POST' | 'HEAD' = 'GET', payload?: object | string) => {
  const response = await server.inject({ method, url, headers: { ...cookieOf(SESSION), ...(typeof payload === 'string' && { 'content-type': 'application/json' }) }, ...(payload !== undefined && { payload }) });
  return { status: response.statusCode, body: response.body === '' ? undefined : response.json<unknown>() };
};

describe('a route about venues that has not asked for the scope', () => {
  const access = { section: 'stock', level: 'sees', place: 'venues' } as const;
  const add = (server: FastifyInstance) => {
    server.get('/api/later/object', { config: { access } }, () => ({ sum: '90000' }));
    server.get('/api/later/text', { config: { access } }, () => 'Кофе у окна');
    server.get('/api/later/nothing', { config: { access } }, (_request, reply) => void reply.code(204).send());
    server.get('/api/later/sent', { config: { access } }, (_request, reply) => void reply.send(Buffer.from('90000')));
    server.get('/api/later/asked', { config: { access } }, (request) => ({ isOurs: scopeOf(request) !== 'group' }));
    server.get('/api/later/refused', { config: { access } }, (_request, reply) => void reply.code(404).send({ error: 'not_found' }));
  };

  test.each(['object', 'text', 'nothing', 'sent'])('fails instead of answering with everything: %s', async (what) => {
    for (const user of [as(MANAGER), as(null, { isOwner: true })]) {
      const server = await start(user);
      add(server);
      expect(await ask(server, `/api/later/${what}`)).toEqual({ status: 500, body: { error: 'internal_error' } });
    }
  });

  test('may ask for it or refuse, and both are answers', async () => {
    const server = await start(as(MANAGER));
    add(server);
    expect(await ask(server, '/api/later/asked')).toEqual({ status: 200, body: { isOurs: true } });
    expect((await ask(server, '/api/later/asked', 'HEAD')).status).toBe(200);
    expect(await ask(server, '/api/later/refused')).toEqual({ status: 404, body: { error: 'not_found' } });
  });
});

test.each([
  ['no place', { section: 'stock', level: 'sees' }, /no place/],
  ['an unknown place', { section: 'stock', level: 'sees', place: 'city' }, /no place/],
  ['no place for a section of the product', { section: 'stock', level: 'sees', place: 'none' }, /"stock" needs a place/],
  ['a place for the system', { section: 'system', level: 'sees', place: 'group' }, /"system" has no place/],
  ['one more section that is unknown', { section: 'stock', level: 'sees', or: [{ section: 'warehouse', level: 'sees' }], place: 'venues' }, /unknown section "warehouse"/],
])('a server with a route that declares %s does not start', async (_what, access, reason) => {
  const server = await start(as(null));
  expect(() => server.get('/api/later', { config: { access: access as never } }, () => 'later')).toThrow(reason);
});

describe('what comes first', () => {
  test('the right, before anybody looks at the body', async () => {
    const server = await start(as({ ...MANAGER, role: 'accountant' }));
    expect(await ask(server, '/api/goods-receipts', 'POST', '{')).toEqual({ status: 403, body: { error: 'not_allowed' } });
    expect(await ask(await start(as(MANAGER)), '/api/goods-receipts', 'POST', '{')).toEqual({ status: 400, body: { error: 'invalid_request' } });
  });

  test('being no owner, before the role is looked at', async () => {
    for (const role of [null, undefined, MANAGER]) expect(await ask(await start(as(role)), '/api/users', 'POST', {})).toEqual({ status: 403, body: { error: 'owner_only' } });
  });
});

test('a role counts from the next request on, also none', async () => {
  const roles: (StoredRole | null)[] = [MANAGER, { ...MANAGER, role: 'buyer' }, null, MANAGER];
  const findSession = vi.fn<(token: string) => Promise<SignedInUser>>();
  for (const role of roles) findSession.mockResolvedValueOnce(as(role));
  const server = await start(as(null), { people: { findSession }, stock: { reader: { readWarehouses: async () => [], readStock: async () => [], readStockItems: async () => [], readAuditLog: async () => [] } } });
  const answers: number[] = [];
  for (const _role of roles) answers.push((await ask(server, `/api/warehouses/${ID}/stock`)).status);
  expect(answers).toEqual([200, 403, 403, 200]);
});

test('the scope is every venue that the role works in now, and everything for the whole group and for an owner', async () => {
  const scopes: unknown[] = [];
  const readUsers: StockOptions['readUsers'] = async (reader) => {
    scopes.push(reader.scope);
    return [];
  };
  const inCity = { ...MANAGER, venues: [], cities: [{ id: ID, name: 'Лесногорье' }], worksIn: [STATION, RIVER] };
  for (const user of [as(MANAGER), as(inCity), as({ ...MANAGER, worksIn: [] }), as({ ...MANAGER, wholeGroup: true, venues: [], worksIn: [] }), as(MANAGER, { isOwner: true })]) await ask(await start(user, { stock: { readUsers } }), '/api/users');
  expect(scopes).toEqual([new Set([RIVER]), new Set([STATION, RIVER]), new Set(), 'group', 'group']);
});

describe('what the session says about the role', () => {
  const accessOf = async (user: SignedInUser) => (await ask(await start(user), '/api/session')).body as { user: { access: unknown } };

  test('nothing without one', async () => {
    for (const role of [null, undefined]) expect((await accessOf(as(role))).user.access).toBeNull();
  });

  test('what it allows and where it was given for, and nothing of how the server knows that', async () => {
    const { user } = await accessOf(as(MANAGER));
    expect(user).toMatchObject({ isOwner: false, access: { role: 'manager', scope: { wholeGroup: false, cities: [], venues: [{ id: RIVER, name: 'Самовар на Заречной' }] }, sections: { stock: 'decides', purchase_orders: 'decides_within', cost: 'sees', group_structure: 'none' } } });
    expect(JSON.stringify(user)).not.toMatch(/worksIn|"system"/);
  });

  test('an owner decides, also with a role from before', async () => {
    for (const role of [undefined, null, MANAGER]) {
      expect((await accessOf(as(role, { isOwner: true }))).user.access).toMatchObject({ role: 'owner', scope: { wholeGroup: true, cities: [], venues: [] }, sections: { group_structure: 'decides', cost: 'sees' } });
    }
  });
});

describe('parts of an answer that belong to another section', () => {
  const ROW = { stockItemId: ID, name: 'Курица', unit: 'kg', quantity: '14.5', cost: '5120', averagePrice: '353.10' } as const;
  const LINE = { stockItemId: ID, quantity: '1', price: '360' };

  test.each(['recorded', 'repeated'] as const)('a buyer who has received goods is not told how much there is, a manager is: %s', async (state) => {
    const stock = {
      recordDocument: async () => ({ state, items: [ROW] }),
      kitchen: { ...KITCHEN, correctPrices: async () => ({ state, items: [{ ...ROW, averagePriceBefore: '340.00' }] }) },
    };
    const sendings = [
      ['/api/goods-receipts', { id: ID, warehouseId: RIVER, happenedAt: '2026-12-25T09:00:00.000Z', lines: [LINE] }],
      [`/api/goods-receipts/${ID}/corrections`, { id: ID, version: 1, prices: [{ lineNumber: 1, price: '1' }] }],
    ] as const;
    for (const [url, body] of sendings) {
      const answer = (role: StoredRole['role']) => start(as({ ...MANAGER, role }), { stock }).then((server) => ask(server, url, 'POST', body));
      expect((await answer('buyer')).body).toEqual({ id: ID });
      expect((await answer('manager')).body).toMatchObject({ id: ID, items: [ROW] });
    }
  });

  const SHIFT = { id: ID, number: 7, accountingDay: '2026-12-25', openedAt: '2026-12-25T07:00:00.000Z', closedAt: null, receiptCount: 1, total: '450', costing: { state: 'calculated', cost: '61.97', foodCost: '13.8', revenueWithoutCost: '0' } } as const;
  const DISH: SoldDish = { dishCode: '00012', dishName: 'Цезарь', dish: null, quantity: '1', sum: '450', cost: null, foodCost: null, problem: 'no_price_yet', missing: [{ stockItemId: ID, name: 'Соус' }] };
  const DETAILS = { ...SHIFT, pointOfSale: null, dishes: [DISH], taken: [{ stockItemId: ID, name: 'Курица', unit: 'kg', kind: 'goods', quantity: '0.15', cost: '61.97' } as const], versions: [] };
  const shifts = { shifts: { readShifts: async () => ({ lastSuccessAt: undefined, shifts: [SHIFT] }), readExchangeReport: () => ({ state: 'waiting', lastSuccessAt: undefined, nextAttemptAt: null }) as const }, shift: { readShift: async () => DETAILS } };

  test('an assistant sees a shift without anything about costs, not even that there is something', async () => {
    const server = await start(as({ ...MANAGER, role: 'assistant_manager' }), shifts);
    const { costing: _costing, ...shift } = SHIFT;
    expect((await ask(server, '/api/shifts')).body).toMatchObject({ shifts: [shift] });
    const { dishCode, dishName, dish, quantity, sum } = DISH;
    expect((await ask(server, `/api/shifts/${ID}`)).body).toEqual({ ...shift, pointOfSale: null, versions: [], dishes: [{ dishCode, dishName, dish, quantity, sum }], taken: [{ stockItemId: ID, name: 'Курица', unit: 'kg', kind: 'goods', quantity: '0.15' }] });
    for (const url of ['/api/shifts', `/api/shifts/${ID}`]) expect(JSON.stringify((await ask(server, url)).body)).not.toMatch(/cost|problem|missing|61\.97/i);
  });

  test('a manager sees all of it', async () => {
    const server = await start(as(MANAGER), shifts);
    expect((await ask(server, '/api/shifts')).body).toMatchObject({ shifts: [SHIFT] });
    expect((await ask(server, `/api/shifts/${ID}`)).body).toEqual(DETAILS);
  });

  test.each([
    ['purchasing_manager', ['recipes']],
    ['assistant_manager', ['price', 'recipes']],
    ['brand_manager', ['price', 'recipes']],
  ] as const)('of a dish a %s is told %j beside its name', async (role, told) => {
    const server = await start(as({ ...MANAGER, role }), { menu: { readDishes: async () => ({ today: '2026-12-25', dishes: [{ id: ID, name: 'Цезарь', brandName: 'Самовар', price: null, recipes: [] }] }) } });
    const { dishes } = z.object({ dishes: z.array(z.looseObject({})) }).parse((await ask(server, '/api/dishes')).body);
    expect(dishes.map((dish) => Object.keys(dish).toSorted())).toEqual([['brandName', 'id', 'name', ...told].toSorted()]);
  });
});

test('a view says which sections are seen', async () => {
  const server = await start(as({ ...MANAGER, role: 'buyer' }));
  server.get('/api/later', { config: { access: { section: 'suppliers', level: 'sees', place: 'group' } } }, (request) => {
    const { sees, userId, isOwner } = viewOf(request);
    return { seen: (['goods_receipts', 'suppliers', 'stock', 'purchase_orders'] as const).filter(sees), userId, isOwner };
  });
  expect((await ask(server, '/api/later')).body).toEqual({ seen: ['goods_receipts', 'suppliers'], userId: ID, isOwner: false });
});
