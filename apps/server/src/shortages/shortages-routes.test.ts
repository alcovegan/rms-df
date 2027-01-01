import { afterEach, expect, test, vi } from 'vitest';

import type { App, ShortagesOptions } from '../app.ts';
import { buildShortagesApp } from './test-support/shortages-app.ts';
import { ANNA, ANNAS_SESSION, AS_ANNA, cookieOf, NOBODYS_SESSION } from '../users/test-support/signed-in.ts';

const ID = '4b3f5a52-61a7-4c55-9d5e-0c3c0f1f2a10';
const [COUNT, OIL] = ['019b7000-0000-7000-8000-000000000701', '019b7000-0000-7000-8000-000000000601'];
const REVIEW = { id: ID, shortages: [{ countId: COUNT, stockItemId: OIL, quantity: '0.80' }] };

let app: App | undefined;

afterEach(async () => {
  await app?.close();
  app = undefined;
});

async function start(changes: Partial<ShortagesOptions>): Promise<App> {
  app = await buildShortagesApp(changes);
  return app;
}

function post(server: App, payload: object, session = ANNAS_SESSION) {
  return server.inject({ method: 'POST', url: '/api/shortage-reviews', headers: cookieOf(session), payload });
}

test('nothing is missing and nobody has ever counted: said as it is, and nobody keeps the answer', async () => {
  const nothing = { cost: '0', lastCountAt: null, warehouses: [] };
  const answer = { ...nothing, lastCounts: [] };
  const response = await (await start({ readShortages: async () => answer })).inject({ url: '/api/shortages', headers: AS_ANNA });
  expect([response.statusCode, response.headers['cache-control']]).toEqual([200, 'no-store']);
  expect(response.json()).toMatchObject(nothing);
});

test('two warehouses of one name are told apart by venue and city, and the last count is known of every venue', async () => {
  const [venueId, warehouseId] = ['019b7000-0000-7000-8000-000000000301', '019b7000-0000-7000-8000-000000000401'];
  const warehouse = { warehouseId, warehouseName: 'Кухня', venueId, venueName: 'Столовая', cityName: 'Бор', cost: '1', items: [] };
  const shared = { ...warehouse, venueId: null, venueName: null, cityName: null };
  const at = '2026-12-31T09:00:00.000Z';
  const answer = { cost: '2', lastCountAt: at, lastCounts: [{ venueId, at }, { venueId: null, at }], warehouses: [warehouse, shared] };
  expect((await (await start({ readShortages: async () => answer })).inject({ url: '/api/shortages', headers: AS_ANNA })).json()).toMatchObject(answer);
});

test('a database that is away is no list without shortages', async () => {
  const response = await (await start({ readShortages: () => Promise.reject(new Error('no connection')) })).inject({ url: '/api/shortages', headers: AS_ANNA });
  expect([response.statusCode, response.json()]).toEqual([503, { error: 'database_unavailable' }]);
});

test.each([
  [{ state: 'recorded' }, 201, { id: ID }],
  [{ state: 'repeated' }, 200, { id: ID }],
  [{ state: 'refused', reason: 'not_found' }, 404, { error: 'not_found' }],
  [{ state: 'refused', reason: 'recorded_differently' }, 409, { error: 'recorded_differently' }],
  [{ state: 'refused', reason: 'changed_meanwhile' }, 409, { error: 'changed_meanwhile' }],
] as const)('%j is answered with %d', async (outcome, status, body) => {
  const recordReview = vi.fn<ShortagesOptions['recordReview']>().mockResolvedValue(outcome);
  const response = await post(await start({ recordReview }), REVIEW);
  expect([response.statusCode, response.json()]).toEqual([status, body]);
  expect(recordReview.mock.calls[0]?.[0]).toMatchObject({ id: ID, authorId: ANNA.id, shortages: [{ countId: COUNT, stockItemId: OIL }] });
});

test('two hundred go at once, and one more does not', async () => {
  const recordReview = vi.fn<ShortagesOptions['recordReview']>().mockResolvedValue({ state: 'recorded' });
  const server = await start({ recordReview });
  const shortages = Array.from({ length: 201 }, (_, index) => ({ countId: COUNT, stockItemId: `019b7000-0000-7000-8000-${String(index).padStart(12, '0')}`, quantity: '1' }));
  expect((await post(server, { id: ID, shortages })).statusCode).toBe(400);
  expect(recordReview).not.toHaveBeenCalled();
  expect((await post(server, { id: ID, shortages: shortages.slice(1) })).statusCode).toBe(201);
});

test('without a person nothing is recorded', async () => {
  const response = await post(await start({}), REVIEW, NOBODYS_SESSION);
  expect([response.statusCode, response.json()]).toEqual([401, { error: 'user_unknown' }]);
});
