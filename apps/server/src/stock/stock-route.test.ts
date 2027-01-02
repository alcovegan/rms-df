import { afterEach, expect, test } from 'vitest';

import type { App, StockOptions } from '../app.ts';
import type { StockReader } from './stock-store.ts';
import { buildStockApp } from './test-support/stock-app.ts';
import { ANNA, AS_ANNA, withoutEmptyRoles } from '../users/test-support/signed-in.ts';

const WAREHOUSE = { id: '019b7000-0000-7000-8000-000000000401', name: 'Склад пиццы на Речной', venueName: null };
/** What ticket 20 adds. Spread in, so that it is no mistake to a type that does not know it yet. */
const OF_GROUP = { venueId: null };
const CHICKEN = { id: '019b7000-0000-7000-8000-000000000601', name: 'Куриное филе', unit: 'kg' } as const;
const ROW = { stockItemId: CHICKEN.id, name: CHICKEN.name, unit: 'kg', quantity: '14.5', cost: '5120', averagePrice: '353.10' } as const;
const ENTRY = {
  id: '019b7000-0000-7000-8000-000000000701',
  at: '2026-12-24T09:00:01.000Z',
  userName: ANNA.name,
  action: 'goods_receipt_recorded',
  documentId: '4b3f5a52-61a7-4c55-9d5e-0c3c0f1f2a10',
  happenedAt: '2026-12-24T09:00:00.000Z',
  warehouseName: WAREHOUSE.name,
  lines: [{ name: CHICKEN.name, unit: 'kg', quantity: '9.5', price: '360' }],
} as const;

const READER: StockReader = {
  readWarehouses: async () => [{ ...WAREHOUSE, ...OF_GROUP }],
  readStockItems: async () => [CHICKEN],
  readStock: async (id) => (id === WAREHOUSE.id ? [ROW] : undefined),
  readAuditLog: async () => [{ ...ENTRY, lines: ENTRY.lines.map((line) => ({ ...line, stockItemId: CHICKEN.id })) }],
};
const BROKEN = () => Promise.reject(new Error('Connection terminated'));

let app: App | undefined;

afterEach(async () => {
  await app?.close();
  app = undefined;
});

async function ask(url: string, changes: Partial<StockOptions> = { reader: READER }) {
  app = await buildStockApp(changes);
  return app.inject({ url: url, headers: AS_ANNA });
}

test.each([
  ['/api/users', { users: [{ ...ANNA, access: 'active' }] }],
  ['/api/warehouses', { warehouses: [WAREHOUSE] }],
  ['/api/stock-items', { stockItems: [CHICKEN] }],
  [`/api/warehouses/${WAREHOUSE.id}/stock`, { items: [ROW] }],
])('%s', async (url, body) => {
  const response = await ask(url);

  expect(response.statusCode).toBe(200);
  expect(response.headers['cache-control']).toBe('no-store');
  expect(withoutEmptyRoles(response.body)).toMatchObject(body);
});

test('/api/audit-log', async () => {
  const response = await ask('/api/audit-log');

  expect(response.statusCode).toBe(200);
  expect(response.headers['cache-control']).toBe('no-store');
  const { entries, ...others } = response.json<{ entries: unknown }>();
  expect(entries).toEqual([ENTRY]);
  // Besides the entries the answer may only say whether there are older ones.
  expect([{}, { hasOlder: false }]).toContainEqual(others);
});

test('the stock of an unknown warehouse is not found', async () => {
  const response = await ask('/api/warehouses/019b7000-0000-7000-8000-000000000999/stock');

  expect(response.statusCode).toBe(404);
  expect(response.json()).toEqual({ error: 'not_found' });
});

test.each(['/api/users', '/api/warehouses', '/api/stock-items', `/api/warehouses/${WAREHOUSE.id}/stock`, '/api/audit-log'])(
  '%s without a database',
  async (url) => {
    const reader = { readWarehouses: BROKEN, readStockItems: BROKEN, readStock: BROKEN, readAuditLog: BROKEN };
    const response = await ask(url, { reader, readUsers: BROKEN });

    expect(response.statusCode).toBe(503);
    expect(response.json()).toEqual({ error: 'database_unavailable' });
  },
);
