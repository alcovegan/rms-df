import { afterEach, expect, test, vi } from 'vitest';

import type { App, ToDealWithOptions } from '../app.ts';
import { buildToDealWithApp } from './test-support/to-deal-with-app.ts';
import { ANNA, ANNAS_SESSION, AS_ANNA, cookieOf, NOBODYS_SESSION } from '../users/test-support/signed-in.ts';

const ID = '4b3f5a52-61a7-4c55-9d5e-0c3c0f1f2a10';
const RISE = { warehouseId: '019b7000-0000-7000-8000-000000000401', stockItemId: '019b7000-0000-7000-8000-000000000601', lastReceiptId: '019b7000-0000-7000-8000-000000000701', price: '386.00' };
const REVIEW = { id: ID, priceRises: [RISE] };

let app: App | undefined;

afterEach(async () => {
  await app?.close();
  app = undefined;
});

async function start(changes: Partial<ToDealWithOptions>): Promise<App> {
  app = await buildToDealWithApp(changes);
  return app;
}

function post(server: App, payload: object, session = ANNAS_SESSION) {
  return server.inject({ method: 'POST', url: '/api/price-rise-reviews', headers: cookieOf(session), payload });
}

test('nobody keeps the answer, and a till that RMS does not know is told as it is', async () => {
  const unknown = { pointOfSaleName: null, venueId: null, venueName: null, dishes: [{ dishCode: '', dishName: '', quantity: '1', sum: '300' }], sum: '300', lastDay: '2026-12-25' };
  const answer = { priceRises: [], belowZero: [], unknownDishes: [{ ...unknown, cityName: null }] };
  const response = await (await start({ readToDealWith: async () => answer })).inject({ url: '/api/to-deal-with', headers: AS_ANNA });
  expect([response.statusCode, response.headers['cache-control']]).toEqual([200, 'no-store']);
  expect(response.json()).toMatchObject({ priceRises: [], belowZero: [], unknownDishes: [unknown] });
});

test('a database that is away is no empty list', async () => {
  const response = await (await start({ readToDealWith: () => Promise.reject(new Error('no connection')) })).inject({ url: '/api/to-deal-with', headers: AS_ANNA });
  expect([response.statusCode, response.json()]).toEqual([503, { error: 'database_unavailable' }]);
});

test.each([
  [{ state: 'recorded' }, 201, { id: ID }],
  [{ state: 'repeated' }, 200, { id: ID }],
  [{ state: 'refused', reason: 'not_found' }, 404, { error: 'not_found' }],
  [{ state: 'refused', reason: 'recorded_differently' }, 409, { error: 'recorded_differently' }],
  [{ state: 'refused', reason: 'changed_meanwhile' }, 409, { error: 'changed_meanwhile' }],
] as const)('%j is answered with %d', async (outcome, status, body) => {
  const recordRiseReview = vi.fn<ToDealWithOptions['recordRiseReview']>().mockResolvedValue(outcome);
  const response = await post(await start({ recordRiseReview }), REVIEW);
  expect([response.statusCode, response.json()]).toEqual([status, body]);
  const { price: _price, ...rise } = RISE;
  expect(recordRiseReview.mock.calls[0]?.[0]).toMatchObject({ id: ID, authorId: ANNA.id, priceRises: [rise] });
});

test('two hundred go at once, and one more does not', async () => {
  const recordRiseReview = vi.fn<ToDealWithOptions['recordRiseReview']>().mockResolvedValue({ state: 'recorded' });
  const server = await start({ recordRiseReview });
  const priceRises = Array.from({ length: 201 }, (_, index) => ({ ...RISE, stockItemId: `019b7000-0000-7000-8000-${String(index).padStart(12, '0')}` }));
  expect((await post(server, { id: ID, priceRises })).statusCode).toBe(400);
  expect(recordRiseReview).not.toHaveBeenCalled();
  expect((await post(server, { id: ID, priceRises: priceRises.slice(1) })).statusCode).toBe(201);
});

test('without a person nothing is recorded', async () => {
  const response = await post(await start({}), REVIEW, NOBODYS_SESSION);
  expect([response.statusCode, response.json()]).toEqual([401, { error: 'user_unknown' }]);
});
