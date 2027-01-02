import { subscribe, unsubscribe } from 'node:diagnostics_channel';

import { GIVEN_ROLES, type GivenRole } from '@rms/domain';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';

import type { RouteAccess } from './access-declaration.ts';
import type { App } from './app.ts';
import { buildWholeApp } from './test-support/whole-app.ts';
import type { SignedInUser } from './users/identify-user.ts';
import { cookieOf, withRole } from './users/test-support/signed-in.ts';
import { createToken } from './users/token.ts';

/*
 * Every address with what it needs and who gets in, written by hand from section 5 of the product description and from ticket 19
 * and not calculated by the code that is tested. A new address has to be added here.
 */

const EVERYBODY: readonly GivenRole[] = GIVEN_ROLES;
const SEES_STOCK: readonly GivenRole[] = ['chef', 'purchasing_manager', 'manager', 'assistant_manager', 'accountant'];
const SEES_RECEIPTS: readonly GivenRole[] = ['purchasing_manager', 'buyer', 'manager', 'assistant_manager', 'accountant'];
const SEES_ORDERS: readonly GivenRole[] = ['purchasing_manager', 'manager', 'assistant_manager', 'accountant'];
const SEES_COST: readonly GivenRole[] = ['brand_manager', 'chef', 'purchasing_manager', 'manager', 'accountant'];
const SEES_SHIFTS: readonly GivenRole[] = ['brand_manager', 'chef', 'manager', 'assistant_manager', 'accountant'];
const SEES_RECIPES: readonly GivenRole[] = ['brand_manager', 'chef', 'purchasing_manager', 'manager', 'assistant_manager'];
const NOBODY: readonly GivenRole[] = [];

interface Expected {
  readonly needs: string;
  readonly place: RouteAccess['place'];
  /** Besides the owner, with a role for one venue. */
  readonly allowed: readonly GivenRole[];
  /** With a role for the whole group, if that makes a difference. */
  readonly ofGroup?: readonly GivenRole[];
}

const one = (needs: string, place: RouteAccess['place'], allowed: readonly GivenRole[], ofGroup?: readonly GivenRole[]): Expected => ({ needs, place, allowed, ...(ofGroup && { ofGroup }) });

const ADDRESSES: Readonly<Record<string, Expected>> = {
  'GET /api/clock': one('system sees', 'none', EVERYBODY),
  'GET /api/morning': one('cost sees', 'venues', SEES_COST),
  'GET /api/venues/:id/days/:day': one('cost sees', 'venues', SEES_COST),
  'GET /api/venues/:id/days/:day/sales': one('cost sees', 'venues', SEES_COST),
  'GET /api/to-deal-with': one('cost sees', 'venues', SEES_COST),
  'POST /api/food-cost-targets': one('group_structure decides', 'group', NOBODY),
  'GET /api/shifts': one('sales_and_shifts sees', 'venues', SEES_SHIFTS),
  'GET /api/shifts/:id': one('sales_and_shifts sees', 'venues', SEES_SHIFTS),
  'GET /api/dishes': one('menu sees', 'group', ['brand_manager', 'chef', 'purchasing_manager', 'manager', 'assistant_manager']),
  'GET /api/preparations': one('recipes sees', 'group', SEES_RECIPES),
  'POST /api/recipes': one('recipes decides', 'group', NOBODY, ['chef']),
  'GET /api/suppliers': one('suppliers sees', 'group', ['chef', 'purchasing_manager', 'buyer', 'manager', 'assistant_manager', 'accountant']),
  'POST /api/agreed-prices': one('suppliers decides', 'group', NOBODY, ['purchasing_manager']),
  'GET /api/purchase-orders': one('purchase_orders sees', 'venues', SEES_ORDERS),
  'GET /api/purchase-orders/:id': one('purchase_orders sees', 'venues', SEES_ORDERS),
  'POST /api/purchase-orders': one('purchase_orders decides_within', 'venues', ['purchasing_manager', 'manager']),
  'GET /api/off-agreement-receipts': one('goods_receipts sees', 'venues', SEES_RECEIPTS),
  'GET /api/warehouses/:id/counted-items': one('goods_receipts sees', 'venues', SEES_RECEIPTS),
  'POST /api/goods-receipts': one('goods_receipts decides', 'venues', ['buyer', 'manager', 'assistant_manager']),
  'POST /api/goods-receipts/:id/corrections': one('goods_receipts decides', 'venues', ['buyer', 'manager', 'assistant_manager']),
  'GET /api/warehouses': one('stock sees, goods_receipts sees, purchase_orders sees', 'venues', ['chef', 'purchasing_manager', 'buyer', 'manager', 'assistant_manager', 'accountant']),
  'GET /api/stock-items': one('stock sees, goods_receipts sees, purchase_orders sees, suppliers sees, recipes sees', 'group', EVERYBODY),
  'GET /api/documents/:id': one('stock sees, goods_receipts sees', 'venues', ['chef', 'purchasing_manager', 'buyer', 'manager', 'assistant_manager', 'accountant']),
  'GET /api/warehouses/:id/stock': one('stock sees', 'venues', SEES_STOCK),
  'GET /api/warehouses/:id/count-sheet': one('stock sees', 'venues', SEES_STOCK),
  'GET /api/stock-counts/:id': one('stock sees', 'venues', SEES_STOCK),
  'POST /api/stock-counts': one('stock decides', 'venues', ['manager']),
  'POST /api/stocktakes': one('stock decides', 'venues', ['manager']),
  'POST /api/stocktakes/:id/corrections': one('stock decides', 'venues', ['manager']),
  'POST /api/cookings': one('stock decides', 'venues', ['manager']),
  'GET /api/shortages': one('stock sees', 'venues', SEES_STOCK),
  'POST /api/shortage-reviews': one('stock decides', 'venues', ['manager']),
  'POST /api/price-rise-reviews': one('suppliers decides', 'venues', ['purchasing_manager']),
  'GET /api/audit-log': one('stock sees', 'venues', SEES_STOCK),
  'GET /api/structure': one('group_structure sees', 'group', NOBODY),
  ...Object.fromEntries(['cities', 'brands', 'legal-entities', 'venues', 'warehouses'].flatMap((part) => [`POST /api/${part}`, `PUT /api/${part}/:id`]).map((address) => [address, one('group_structure decides', 'group', NOBODY)])),
  'GET /api/users': one('employees_and_roles sees', 'venues', ['manager', 'assistant_manager']),
  'POST /api/users': one('employees_and_roles decides', 'group', NOBODY),
  'PUT /api/users/:id': one('employees_and_roles decides', 'group', NOBODY),
  'POST /api/users/:id/invitations': one('employees_and_roles decides', 'group', NOBODY),
};

const ONLY_OWNER = new Set(['POST /api/users', 'PUT /api/users/:id', 'POST /api/users/:id/invitations']);

const [VENUE, ID] = ['019b7000-0000-7000-8000-000000000301', '4b3f5a52-61a7-4c55-9d5e-0c3c0f1f2a10'];
const person = (changes: Partial<SignedInUser>): SignedInUser => ({ id: ID, name: 'Дарья', position: 'повар', phone: null, isOwner: false, ...changes });
const [OWNERS, NO_ROLE] = [createToken(), createToken()];
const ofVenue = new Map(GIVEN_ROLES.map((role) => [role, createToken()]));
const ofGroup = new Map(GIVEN_ROLES.map((role) => [role, createToken()]));
const SESSIONS = new Map<string, SignedInUser>([
  [OWNERS, person({ isOwner: true })],
  [NO_ROLE, person({ ...withRole(null) })],
  ...[...ofVenue].map(([role, token]) => [token, person({ ...withRole({ role, wholeGroup: false, cities: [], venues: [{ id: VENUE, name: 'Кафе' }], worksIn: [VENUE] }) })] as const),
  ...[...ofGroup].map(([role, token]) => [token, person({ ...withRole({ role, wholeGroup: true, cities: [], venues: [], worksIn: [] }) })] as const),
]);

let app: App;
const declared = new Map<string, RouteAccess>();

beforeAll(async () => {
  const watch = (message: unknown): void => {
    (message as { fastify: FastifyInstance }).fastify.addHook('onRoute', ({ method, url, config }) => {
      for (const name of [method].flat()) if (config && name !== 'HEAD' && !config.isOpen) declared.set(`${name} ${url}`, config.access);
    });
  };
  subscribe('fastify.initialization', watch);
  try {
    app = await buildWholeApp(SESSIONS);
  } finally {
    unsubscribe('fastify.initialization', watch);
  }
});
afterAll(() => app.close());

test('every closed address needs exactly this', () => {
  const needs = ({ section, level, or = [], place }: RouteAccess) => `${[{ section, level }, ...or].map((each) => `${each.section} ${each.level}`).join(', ')} @ ${place}`;
  const expected = Object.entries(ADDRESSES).map(([address, { needs: wanted, place }]) => [address, `${wanted} @ ${place}`]);
  // An address that is not listed here is noticed by the scenario with the table of the roles.
  expect(Object.fromEntries([...declared].map(([address, access]) => [address, needs(access)]))).toMatchObject(Object.fromEntries(expected));
});

/** Without a right body: whoever gets through is told that, and nobody else. */
async function ask(address: string, token: string): Promise<[number, unknown]> {
  const [method, url] = address.split(' ') as ['GET' | 'POST' | 'PUT', string];
  const response = await app.inject({ method, url: url.replace(':id', VENUE).replace(':day', '2026-12-25'), headers: cookieOf(token), ...(method !== 'GET' && { payload: {} }) });
  return [response.statusCode, response.json<{ error?: string }>().error];
}

describe.each(Object.entries(ADDRESSES))('%s', (address, { allowed, ofGroup: allowedInGroup = allowed }) => {
  const refused = [403, ONLY_OWNER.has(address) ? 'owner_only' : 'not_allowed'];

  test('an owner gets in, somebody without a role does not, and nobody is told what is wrong with the body before', async () => {
    expect((await ask(address, OWNERS))[0]).not.toBe(403);
    // Only the clock is for everybody.
    expect(await ask(address, NO_ROLE)).toEqual(address === 'GET /api/clock' ? [503, 'database_unavailable'] : refused);
  });

  test.each([
    ['one venue', ofVenue, allowed],
    ['the whole group', ofGroup, allowedInGroup],
  ] as const)('of those with a role for %s exactly the right ones get in', async (_where, tokens, expected) => {
    const answers = new Map<GivenRole, readonly [number, unknown]>();
    for (const [role, token] of tokens) answers.set(role, await ask(address, token));
    const isInside = ([status]: readonly [number, unknown]) => status === 400 || status === 503;
    expect([...answers].filter(([, answer]) => isInside(answer)).map(([role]) => role)).toEqual(GIVEN_ROLES.filter((role) => expected.includes(role)));
    expect([...answers].filter(([role, answer]) => !expected.includes(role) && JSON.stringify(answer) !== JSON.stringify(refused))).toEqual([]);
  });
});
