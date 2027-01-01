import { afterEach, expect, test, vi } from 'vitest';

import type { App } from '../app.ts';
import type { OrderOutcome, OrderRefusal, RecordOrder } from './order-store.ts';
import type { RecordAgreedPrice } from './price-store.ts';
import { buildPurchasesApp } from './test-support/purchases-app.ts';
import { ANNA, ANNAS_SESSION, AS_ANNA, cookieOf, NOBODYS_SESSION } from '../users/test-support/signed-in.ts';

const ID = '4b3f5a52-61a7-4c55-9d5e-0c3c0f1f2a10';
const FARM = '019b7000-0000-7000-8000-000000000901';
const CHICKEN = '019b7000-0000-7000-8000-000000000601';
const PRICE = { id: ID, supplierId: FARM, stockItemId: CHICKEN, price: '350.50', validFrom: '2026-01-01', validTo: null };
const ORDER = { id: ID, supplierId: FARM, warehouseId: '019b7000-0000-7000-8000-000000000401', lines: [{ stockItemId: CHICKEN, quantity: '10', agreedPriceId: ID }] };

let app: App | undefined;

afterEach(async () => {
  await app?.close();
  app = undefined;
});

async function send(changes: Parameters<typeof buildPurchasesApp>[0], url: string, payload: object, session = ANNAS_SESSION) {
  await app?.close();
  app = await buildPurchasesApp(changes);
  return app.inject({ method: 'POST', url, payload, headers: cookieOf(session) });
}
const orders = (outcome: OrderOutcome) => vi.fn<RecordOrder>().mockResolvedValue(outcome);

test('a price is created once, a repeated one is not, and its author is the person who is signed in', async () => {
  const recordAgreedPrice = vi.fn<RecordAgreedPrice>().mockResolvedValueOnce({ state: 'recorded' }).mockResolvedValueOnce({ state: 'repeated' });

  const first = await send({ recordAgreedPrice }, '/api/agreed-prices', PRICE);
  const second = await send({ recordAgreedPrice }, '/api/agreed-prices', PRICE);

  expect([first.statusCode, second.statusCode]).toEqual([201, 200]);
  expect([first.json(), second.json()]).toEqual([{ id: ID }, { id: ID }]);
  expect(recordAgreedPrice.mock.lastCall?.[0]).toMatchObject({ id: ID, authorId: ANNA.id, validTo: null });
});

test.each<[OrderRefusal, number, string]>([
  ['not_found', 404, 'not_found'],
  ['not_goods', 409, 'not_goods'],
  ['agreed_price_changed', 409, 'agreed_price_changed'],
  ['recorded_differently', 409, 'recorded_differently'],
])('an order refused with %s: %d', async (reason, status, error) => {
  const response = await send({ recordOrder: orders({ state: 'refused', reason }) }, '/api/purchase-orders', ORDER);

  expect(response.statusCode).toBe(status);
  expect(response.json()).toEqual({ error });
});

test('nobody unknown records anything', async () => {
  const recordOrder = orders({ state: 'recorded' });
  const response = await send({ recordOrder }, '/api/purchase-orders', ORDER, NOBODYS_SESSION);

  expect(response.statusCode).toBe(401);
  expect(recordOrder).not.toHaveBeenCalled();
});

test('a failure of the database does not look like a refusal: the order may be recorded', async () => {
  const response = await send({ recordOrder: vi.fn<RecordOrder>().mockRejectedValue(new Error('Query read timeout')) }, '/api/purchase-orders', ORDER);

  expect(response.statusCode).toBe(503);
  expect(response.json()).toEqual({ error: 'database_unavailable' });
});

test('an order that nobody knows is not found, and what is no id is wrong', async () => {
  app = await buildPurchasesApp({ readOrder: async () => undefined });

  expect((await app.inject({ url: `/api/purchase-orders/${ID}`, headers: AS_ANNA })).statusCode).toBe(404);
  expect((await app.inject({ url: '/api/purchase-orders/1', headers: AS_ANNA })).statusCode).toBe(400);
});
