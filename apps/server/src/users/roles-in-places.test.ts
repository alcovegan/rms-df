import { subscribe, unsubscribe } from 'node:diagnostics_channel';

import type { GroupSection, Scope } from '@rms/domain';
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, test } from 'vitest';

import type { App } from '../app.ts';
import { buildWholeApp } from '../test-support/whole-app.ts';
import { NOT_ASKED_YET } from '../till/exchange.ts';
import type { SignedInUser, View } from './identify-user.ts';
import type { StoredRole } from './stored-role.ts';
import { cookieOf } from './test-support/signed-in.ts';
import { createToken } from './token.ts';

/*
 * Somebody with two roles in two venues, and a third one for the whole group or in another place. For every address with data of
 * venues: which venues its reader or recorder is given. Written by hand from the table of roles, not calculated by the code.
 */

const [STATION, FOREST, CITY, ID] = ['019b7000-0000-7000-8000-000000010301', '019b7000-0000-7000-8000-000000010303', '019b7000-0000-7000-8000-000000010001', '4b3f5a52-61a7-4c55-9d5e-0c3c0f1f2a10'];
const SESSION = createToken();
const at = (role: StoredRole['role'], ...venues: string[]): StoredRole => ({ role, wholeGroup: false, cities: [], venues: [], worksIn: venues.map((id) => ({ id, cityId: CITY })) });
const forGroup = (role: StoredRole['role']): StoredRole => ({ role, wholeGroup: true, cities: [], venues: [], worksIn: [] });

let app: App | undefined;
afterEach(async () => {
  await app?.close();
  app = undefined;
});

const MOMENT = '2026-12-25T09:00:00.000Z';
const DOCUMENT = { id: ID, warehouseId: ID, happenedAt: MOMENT };
const PRICED = { ...DOCUMENT, lines: [{ stockItemId: ID, quantity: '1', price: '360' }] };
const CORRECTION = { id: ID, version: 1, prices: [{ lineNumber: 1, price: '1' }] };
/** Bodies that are right, so that the recorder is asked. */
const BODIES: Readonly<Record<string, object>> = {
  '/api/goods-receipts': PRICED,
  [`/api/goods-receipts/${ID}/corrections`]: CORRECTION,
  '/api/stocktakes': PRICED,
  [`/api/stocktakes/${ID}/corrections`]: CORRECTION,
  '/api/cookings': { ...DOCUMENT, preparationId: ID, quantity: '1', recipeId: ID },
  '/api/stock-counts': { ...DOCUMENT, lines: [{ stockItemId: ID, quantity: '1' }] },
  '/api/purchase-orders': { id: ID, supplierId: ID, warehouseId: ID, lines: [{ stockItemId: ID, quantity: '1', agreedPriceId: ID }] },
  '/api/shortage-reviews': { id: ID, shortages: [{ countId: ID, stockItemId: ID, quantity: '1' }] },
  '/api/price-rise-reviews': { id: ID, priceRises: [{ warehouseId: ID, stockItemId: ID, lastReceiptId: ID, price: '1' }] },
};

type Given = Scope | Pick<View, 'scope' | 'seenIn'>;
const isView = (given: Given): given is Pick<View, 'scope' | 'seenIn'> => typeof given === 'object' && 'seenIn' in given;

/** What the reader or recorder behind an address is given by this person. Undefined: nobody has got that far. */
async function askAs(roles: readonly StoredRole[], address: string): Promise<{ readonly status: number; readonly given: Given | undefined }> {
  let given: Given | undefined;
  /** The last thing that each of them is given says for which venues it is. */
  const take = (...all: readonly unknown[]): Promise<never> => {
    given = all.at(-1) as Given;
    return Promise.reject(new Error('There is no database here'));
  };
  const user: SignedInUser = { id: ID, name: 'Нина', position: 'управляющий и закупщик', phone: null, isOwner: false, roles };
  await app?.close();
  app = await buildWholeApp(new Map([[SESSION, user]]), {
    shifts: { readShifts: take, readExchangeReport: () => NOT_ASKED_YET },
    shift: { readShift: take },
    stock: {
      readUsers: take,
      recordDocument: take,
      reader: { readWarehouses: take, readStockItems: take, readStock: take, readAuditLog: take },
      kitchen: { readPreparations: take, recordRecipe: take, recordCooking: take, correctPrices: take, readDocument: take },
      purchases: { readSuppliers: take, readOrders: take, readOrder: take, readOffAgreementReceipts: take, recordAgreedPrice: take, recordOrder: take },
      counts: { readCountSheet: take, readCountedItems: take, readCount: take, recordCount: take },
      morning: { readMorning: take, readVenueDay: take, readDishSales: take, recordTarget: take, readExchangeReport: () => NOT_ASKED_YET },
      shortages: { readShortages: take, recordReview: take },
      toDealWith: { readToDealWith: take, recordRiseReview: take },
    },
  });
  const [method, url] = address.split(' ') as ['GET' | 'POST', string];
  const response = await app.inject({ method, url, headers: cookieOf(SESSION), ...(method === 'POST' && { payload: BODIES[url] ?? {} }) });
  return { status: response.statusCode, given };
}

async function scopeGivenTo(roles: readonly StoredRole[], address: string): Promise<unknown> {
  const { status, given } = await askAs(roles, address);
  if (given === undefined) return status;
  const scope = isView(given) ? given.scope : given;
  return scope === 'group' ? scope : [...scope].toSorted();
}

const DAY = `/api/venues/${STATION}/days/2026-12-24`;
const ONLY_STATION = [STATION];
const BOTH = [STATION, FOREST];

/** A manager of the station who buys for the forest, and a purchasing manager of the forest who assists at the station. */
const ADDRESSES: readonly (readonly [string, unknown, unknown])[] = [
  ['GET /api/morning', ONLY_STATION, [FOREST]],
  [`GET ${DAY}`, ONLY_STATION, [FOREST]],
  [`GET ${DAY}/sales`, ONLY_STATION, [FOREST]],
  ['GET /api/to-deal-with', ONLY_STATION, [FOREST]],
  ['GET /api/shifts', ONLY_STATION, ONLY_STATION],
  [`GET /api/shifts/${ID}`, ONLY_STATION, ONLY_STATION],
  ['GET /api/purchase-orders', ONLY_STATION, BOTH],
  [`GET /api/purchase-orders/${ID}`, ONLY_STATION, BOTH],
  ['POST /api/purchase-orders', ONLY_STATION, [FOREST]],
  ['GET /api/off-agreement-receipts', BOTH, BOTH],
  [`GET /api/warehouses/${ID}/counted-items`, BOTH, BOTH],
  ['POST /api/goods-receipts', BOTH, ONLY_STATION],
  [`POST /api/goods-receipts/${ID}/corrections`, BOTH, ONLY_STATION],
  ['GET /api/warehouses', BOTH, BOTH],
  [`GET /api/warehouses/${ID}/stock`, ONLY_STATION, BOTH],
  [`GET /api/warehouses/${ID}/count-sheet`, ONLY_STATION, BOTH],
  [`GET /api/stock-counts/${ID}`, ONLY_STATION, BOTH],
  ['POST /api/stock-counts', ONLY_STATION, 403],
  ['POST /api/stocktakes', ONLY_STATION, 403],
  [`POST /api/stocktakes/${ID}/corrections`, ONLY_STATION, 403],
  ['POST /api/cookings', ONLY_STATION, 403],
  ['GET /api/shortages', ONLY_STATION, BOTH],
  ['POST /api/shortage-reviews', ONLY_STATION, 403],
  ['POST /api/price-rise-reviews', 403, [FOREST]],
  ['GET /api/audit-log', ONLY_STATION, BOTH],
  [`GET /api/documents/${ID}`, BOTH, BOTH],
  ['GET /api/users', ONLY_STATION, ONLY_STATION],
];

describe.each(ADDRESSES)('%s', (address, ofManager, ofPurchasing) => {
  test('is asked only for the venues of the role that allows just this', async () => {
    expect(await scopeGivenTo([at('manager', STATION), at('buyer', FOREST)], address)).toEqual(ofManager);
    expect(await scopeGivenTo([at('assistant_manager', STATION), at('purchasing_manager', FOREST)], address)).toEqual(ofPurchasing);
  });

  test('a role in a city without venues lets them in and gives nothing, and one for the whole group gives all', async () => {
    const role = ofManager === 403 ? 'purchasing_manager' : 'manager';
    expect(await scopeGivenTo([at(role)], address)).toEqual([]);
    expect(await scopeGivenTo([at(role), forGroup(role)], address)).toBe('group');
  });
});

test('every address of the server with data of venues is in this list', async () => {
  const declared = new Set<string>();
  const watch = (message: unknown): void => {
    (message as { fastify: FastifyInstance }).fastify.addHook('onRoute', ({ method, url, config }) => {
      for (const name of [method].flat()) if (name !== 'HEAD' && config?.access.place === 'venues') declared.add(`${name} ${url}`);
    });
  };
  subscribe('fastify.initialization', watch);
  try {
    app = await buildWholeApp(new Map());
  } finally {
    unsubscribe('fastify.initialization', watch);
  }
  expect(declared).toEqual(new Set(ADDRESSES.map(([address]) => address.replace(DAY, '/api/venues/:id/days/:day').replaceAll(ID, ':id'))));
});

test('another section of an answer has places of its own', async () => {
  const placesOf = async (roles: readonly StoredRole[], address: string, ...sections: readonly GroupSection[]) => {
    const { given } = await askAs(roles, address);
    if (!given || !isView(given)) throw new Error(`${address} is not given a view`);
    return sections.map((section) => {
      const scope = given.seenIn(section);
      return scope === 'group' ? scope : [...scope];
    });
  };
  const [shiftsOf, receives] = [[at('assistant_manager', STATION), at('manager', FOREST)], [at('manager', STATION), at('buyer', FOREST)]];
  expect(await placesOf(shiftsOf, 'GET /api/shifts', 'cost')).toEqual([[FOREST]]);
  expect(await placesOf(receives, 'POST /api/goods-receipts', 'stock', 'purchase_orders')).toEqual([[STATION], [STATION]]);
  expect(await placesOf(receives, `POST /api/goods-receipts/${ID}/corrections`, 'stock')).toEqual([[STATION]]);
  expect(await placesOf(receives, `GET /api/documents/${ID}`, 'stock', 'goods_receipts')).toEqual([[STATION], [STATION, FOREST]]);
  expect(await placesOf([at('chef', STATION), at('manager', FOREST)], 'GET /api/to-deal-with', 'goods_receipts', 'stock')).toEqual([[FOREST], [STATION, FOREST]]);
  expect(await placesOf([...receives, forGroup('accountant')], 'GET /api/audit-log', 'stock', 'employees_and_roles')).toEqual(['group', [STATION]]);
});

describe('common things', () => {
  const recipe = (...roles: readonly StoredRole[]) => askAs(roles, 'POST /api/recipes').then(({ status }) => status);

  test('are recorded with one role that decides and works everywhere, not with two that do half of it', async () => {
    expect(await recipe(at('chef', STATION), forGroup('brand_manager'))).toBe(403);
    expect(await recipe(forGroup('chef'), at('manager', STATION))).toBe(400);
  });
});
