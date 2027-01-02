import { GROUP_SECTIONS } from '@rms/domain';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { afterEach, describe, expect, expectTypeOf, test, vi } from 'vitest';
import { z } from 'zod';

import type { App, KitchenOptions, StockOptions } from '../app.ts';
import { buildWholeApp } from '../test-support/whole-app.ts';
import { type SoldDish, withoutCosts } from '../sales/shift-details.ts';
import { type RequestAbout, scopeOf, seesCommon, type SignedInUser, userOf, type View } from './identify-user.ts';
import type { StoredRole } from './stored-role.ts';
import { cookieOf } from './test-support/signed-in.ts';
import { createToken } from './token.ts';

const [RIVER, STATION] = ['019b7000-0000-7000-8000-000000010305', '019b7000-0000-7000-8000-000000010301'];
const ID = '4b3f5a52-61a7-4c55-9d5e-0c3c0f1f2a10';
const SESSION = createToken();
const [RIVER_CITY, FOREST_CITY] = ['019b7000-0000-7000-8000-000000010002', '019b7000-0000-7000-8000-000000010001'];
const MANAGER: StoredRole = { role: 'manager', wholeGroup: false, cities: [], venues: [{ id: RIVER, name: 'Самовар на Заречной' }], worksIn: [{ id: RIVER, cityId: RIVER_CITY }] };
const as = (role: StoredRole | readonly StoredRole[] | undefined, changes: Partial<SignedInUser> = {}): SignedInUser => ({ id: ID, name: 'Дарья', position: 'повар', phone: null, isOwner: false, ...(role !== undefined && { roles: [role].flat() as StoredRole[] }), ...changes });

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
    for (const user of [as(MANAGER), as([], { isOwner: true })]) {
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
  const server = await start(as([]));
  expect(() => server.get('/api/later', { config: { access: access as never } }, () => 'later')).toThrow(reason);
});

describe('what comes first', () => {
  test('the right, before anybody looks at the body', async () => {
    const server = await start(as({ ...MANAGER, role: 'accountant' }));
    expect(await ask(server, '/api/goods-receipts', 'POST', '{')).toEqual({ status: 403, body: { error: 'not_allowed' } });
    expect(await ask(await start(as(MANAGER)), '/api/goods-receipts', 'POST', '{')).toEqual({ status: 400, body: { error: 'invalid_request' } });
  });

  test('being no owner, before the role is looked at', async () => {
    for (const role of [[], undefined, MANAGER]) expect(await ask(await start(as(role)), '/api/users', 'POST', {})).toEqual({ status: 403, body: { error: 'owner_only' } });
  });
});

test('a role counts from the next request on, also none', async () => {
  const roles: (StoredRole | StoredRole[])[] = [MANAGER, { ...MANAGER, role: 'buyer' }, [], [{ ...MANAGER, role: 'buyer' }, MANAGER]];
  const findSession = vi.fn<(token: string) => Promise<SignedInUser>>();
  for (const role of roles) findSession.mockResolvedValueOnce(as(role));
  const server = await start(as([]), { people: { findSession }, stock: { reader: { readWarehouses: async () => [], readStock: async () => [], readStockItems: async () => [], readAuditLog: async () => [] } } });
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
  const inCity = { ...MANAGER, venues: [], cities: [{ id: FOREST_CITY, name: 'Лесногорье' }], worksIn: [STATION, RIVER].map((id) => ({ id, cityId: FOREST_CITY })) };
  for (const user of [as(MANAGER), as(inCity), as({ ...MANAGER, worksIn: [] }), as({ ...MANAGER, wholeGroup: true, venues: [], worksIn: [] }), as(MANAGER, { isOwner: true })]) await ask(await start(user, { stock: { readUsers } }), '/api/users');
  expect(scopes).toEqual([new Set([RIVER]), new Set([STATION, RIVER]), new Set(), 'group', 'group']);
});

describe('what the session says about the roles', () => {
  const accessOf = async (user: SignedInUser) => z.object({ user: z.object({ access: accessSchema.nullable() }) }).parse((await ask(await start(user), '/api/session')).body).user.access;
  const levelsSchema = z.record(z.string(), z.string());
  const accessSchema = z.looseObject({ roles: z.array(z.looseObject({ role: z.string() })), everywhere: levelsSchema, venues: z.array(z.object({ id: z.string(), cityId: z.string(), levels: levelsSchema })) });
  const BUYER: StoredRole = { role: 'buyer', wholeGroup: false, cities: [{ id: FOREST_CITY, name: 'Лесногорье' }], venues: [], worksIn: [{ id: STATION, cityId: FOREST_CITY }] };

  test('nothing without one', async () => {
    for (const roles of [[], undefined]) expect(await accessOf(as(roles))).toBeNull();
  });

  test('each with its places, and every venue with what is allowed there', async () => {
    const access = await accessOf(as([MANAGER, BUYER]));
    expect(access?.roles).toEqual([
      { role: 'buyer', wholeGroup: false, cities: BUYER.cities, venues: [] },
      { role: 'manager', wholeGroup: false, cities: [], venues: MANAGER.venues },
    ]);
    expect(access?.venues).toMatchObject([
      { id: STATION, cityId: FOREST_CITY, levels: { stock: 'none', goods_receipts: 'decides', cost: 'none', suppliers: 'sees' } },
      { id: RIVER, cityId: RIVER_CITY, levels: { stock: 'decides', goods_receipts: 'decides', purchase_orders: 'decides_within', cost: 'sees' } },
    ]);
    for (const levels of [access?.everywhere, ...(access?.venues.map((venue) => venue.levels) ?? [])]) expect(Object.keys(levels ?? {})).toEqual([...GROUP_SECTIONS]);
    expect(Object.values(access?.everywhere ?? {}).filter((level) => level !== 'none')).toEqual([]);
    expect(JSON.stringify(access)).not.toMatch(/worksIn|"system"/);
  });

  test('in one venue the highest level, and the roles for the whole group count there too', async () => {
    const access = await accessOf(as([{ ...MANAGER, role: 'assistant_manager' }, { ...MANAGER, role: 'brand_manager', wholeGroup: true, venues: [], worksIn: [] }]));
    expect(access?.everywhere).toMatchObject({ sale_prices: 'decides', stock: 'none', cost: 'sees' });
    expect(access?.venues).toMatchObject([{ id: RIVER, levels: { sale_prices: 'decides', stock: 'proposes', cost: 'sees' } }]);
  });

  test('roles for the whole group alone need no list of venues', async () => {
    expect(await accessOf(as({ ...MANAGER, role: 'chef', wholeGroup: true, venues: [], worksIn: [] }))).toMatchObject({ everywhere: { recipes: 'decides' }, venues: [] });
  });

  test('an owner decides, also with roles from before', async () => {
    for (const roles of [undefined, [], [MANAGER, BUYER]]) {
      expect(await accessOf(as(roles, { isOwner: true }))).toMatchObject({ roles: [{ role: 'owner', wholeGroup: true, cities: [], venues: [] }], everywhere: { group_structure: 'decides', cost: 'sees' }, venues: [] });
    }
  });

  test('a page of the version before finds what it reads, as long as there is one role', async () => {
    expect(await accessOf(as(MANAGER))).toMatchObject({ role: 'manager', scope: { wholeGroup: false, cities: [], venues: MANAGER.venues }, sections: { stock: 'decides', purchase_orders: 'decides_within', cost: 'sees', group_structure: 'none' } });
    expect(await accessOf(as([MANAGER], { isOwner: true }))).toMatchObject({ role: 'owner', scope: { wholeGroup: true }, sections: { group_structure: 'decides' } });
    const several = await accessOf(as([MANAGER, BUYER]));
    for (const field of ['role', 'scope', 'sections']) expect(several).not.toHaveProperty(field);
  });
});

describe('parts of an answer that belong to another section', () => {
  const ROW = { stockItemId: ID, name: 'Курица', unit: 'kg', quantity: '14.5', cost: '5120', averagePrice: '353.10' } as const;
  const LINE = { stockItemId: ID, quantity: '1', price: '360' };

  test.each(['recorded', 'repeated'] as const)('what a receipt has left in the stock is told only if the store tells it: %s', async (state) => {
    const sendings = [
      ['/api/goods-receipts', { id: ID, warehouseId: RIVER, happenedAt: '2026-12-25T09:00:00.000Z', lines: [LINE] }],
      [`/api/goods-receipts/${ID}/corrections`, { id: ID, version: 1, prices: [{ lineNumber: 1, price: '1' }] }],
    ] as const;
    for (const [url, body] of sendings) {
      const answer = async (items: object) => ask(await start(as(MANAGER), { stock: { recordDocument: async () => ({ state, ...items }), kitchen: { ...KITCHEN, correctPrices: async () => ({ state, ...items }) } } }), url, 'POST', body);
      expect((await answer({})).body).toEqual({ id: ID });
      expect((await answer({ items: [{ ...ROW, averagePriceBefore: '340.00' }] })).body).toMatchObject({ id: ID, items: [ROW] });
    }
  });

  test('of two shifts in one list only one may have costs', async () => {
    const shift = { id: ID, number: 7, accountingDay: '2026-12-25', openedAt: '2026-12-25T07:00:00.000Z', closedAt: null, receiptCount: 1, total: '450' };
    const shifts = [{ ...shift, costing: { state: 'calculated', cost: '61.97', foodCost: '13.8', revenueWithoutCost: '0' } } as const, shift];
    const server = await start(as(MANAGER), { shifts: { readShifts: async () => ({ lastSuccessAt: undefined, shifts }), readExchangeReport: () => ({ state: 'waiting', lastSuccessAt: undefined, nextAttemptAt: null }) } });
    expect((await ask(server, '/api/shifts')).body).toMatchObject({ shifts: [{ costing: { cost: '61.97' } }, {}] });
    expect(JSON.stringify(((await ask(server, '/api/shifts')).body as { shifts: unknown[] }).shifts[1])).not.toContain('cost');
  });

  test('a shift without costs says nothing of them, not even that there is something', async () => {
    const dish: SoldDish = { dishCode: '00012', dishName: 'Цезарь', dish: null, quantity: '1', sum: '450', cost: null, foodCost: null, problem: 'no_price_yet', missing: [{ stockItemId: ID, name: 'Соус' }] };
    const taken = { stockItemId: ID, name: 'Курица', unit: 'kg', kind: 'goods', quantity: '0.15', cost: '61.97' } as const;
    const details = { id: ID, costing: { cost: '61.97' }, dishes: [dish], taken: [taken] };
    expect(withoutCosts(details)).toEqual({ id: ID, dishes: [{ dishCode: '00012', dishName: 'Цезарь', dish: null, quantity: '1', sum: '450' }], taken: [{ stockItemId: ID, name: 'Курица', unit: 'kg', kind: 'goods', quantity: '0.15' }] });
  });

  test('every warehouse says what may be done just there', async () => {
    const readWarehouses = async () => [{ id: STATION, name: 'Склад на Вокзальной', venueId: STATION, venueName: null }, { id: RIVER, name: 'Склад на Заречной', venueId: RIVER, venueName: null }, { id: ID, name: 'Общий', venueId: null, venueName: null }];
    const reader = { readWarehouses, readStock: notExpected, readStockItems: notExpected, readAuditLog: notExpected };
    const buyer: StoredRole = { role: 'buyer', wholeGroup: false, cities: [], venues: [], worksIn: [{ id: STATION, cityId: FOREST_CITY }] };
    const accountant: StoredRole = { role: 'accountant', wholeGroup: true, cities: [], venues: [], worksIn: [] };
    const levels = (stock: string, goods_receipts: string, purchase_orders: string) => ({ levels: { stock, goods_receipts, purchase_orders } });
    expect((await ask(await start(as([MANAGER, buyer, accountant]), { stock: { reader } }), '/api/warehouses')).body).toMatchObject({
      warehouses: [
        { venueId: STATION, ...levels('sees', 'decides', 'sees') },
        { venueId: RIVER, ...levels('decides', 'decides', 'decides_within') },
        { venueId: null, ...levels('sees', 'sees', 'sees') },
      ],
    });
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

describe('whether somebody sees a section «somewhere»', () => {
  test('cannot be asked on an address with data of venues: that does not even compile', () => {
    expectTypeOf<FastifyRequest>().not.toExtend<RequestAbout<'group'>>();
    expectTypeOf<RequestAbout<'venues'>>().not.toExtend<RequestAbout<'group'>>();
    expectTypeOf(seesCommon).parameter(0).toEqualTypeOf<RequestAbout<'group'>>();
    expectTypeOf<View>().not.toHaveProperty('sees');
    expectTypeOf(userOf).returns.toEqualTypeOf<Pick<SignedInUser, 'id'>>();
  });

  test('a common thing is seen with any of the roles', async () => {
    const readDishes = async () => ({ today: '2026-12-25', dishes: [{ id: ID, name: 'Цезарь', brandName: 'Самовар', price: '450', recipes: [] }] });
    const server = await start(as([{ ...MANAGER, role: 'purchasing_manager' }, { ...MANAGER, role: 'accountant', worksIn: [] }]), { menu: { readDishes } });
    expect((await ask(server, '/api/dishes')).body).toMatchObject({ dishes: [{ price: '450', recipes: [] }] });
  });
});
