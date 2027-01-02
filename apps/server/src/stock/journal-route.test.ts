import { afterEach, expect, test, vi } from 'vitest';

import type { App } from '../app.ts';
import type { AuditEntry, StockReader } from './stock-store.ts';
import { buildStockApp } from './test-support/stock-app.ts';
import { ANNA, AS_ANNA } from '../users/test-support/signed-in.ts';

const ID = '019b7000-0000-7000-8000-000000000701';
const SHOWN = 100;

/** The newest first. */
function entries(count: number): AuditEntry[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `019b7000-0000-7000-8000-${String(count - index).padStart(12, '0')}`,
    at: '2026-12-24T09:00:01.000Z',
    userName: ANNA.name,
    action: 'goods_receipt_recorded',
    documentId: '4b3f5a52-61a7-4c55-9d5e-0c3c0f1f2a10',
    happenedAt: '2026-12-24T09:00:00.000Z',
    warehouseName: 'Склад пиццы на Речной',
    lines: [],
  }));
}

let app: App | undefined;

afterEach(async () => {
  await app?.close();
  app = undefined;
});

/** The reader gives one entry more than is shown, if there is one. */
async function ask(url: string, answer: Awaited<ReturnType<StockReader['readAuditLog']>>) {
  const readAuditLog = vi.fn<StockReader['readAuditLog']>().mockResolvedValue(answer);
  const notExpected = () => Promise.reject(new Error('The test does not expect this question'));
  app = await buildStockApp({ reader: { readAuditLog, readWarehouses: notExpected, readStockItems: notExpected, readStock: notExpected } });
  return { response: await app.inject({ url: url, headers: AS_ANNA }), readAuditLog };
}

test.each([
  [0, false],
  [SHOWN, false],
  [SHOWN + 1, true],
])('of %d entries at most a hundred are shown, and older ones: %s', async (count, hasOlder) => {
  const all = entries(count);
  const { response, readAuditLog } = await ask('/api/audit-log', all);

  expect(response.json()).toEqual({ entries: all.slice(0, SHOWN), hasOlder });
  // Whatever else the reader is given: ticket 19 adds whose entries may be read.
  expect(readAuditLog.mock.lastCall).toContain(undefined);
});

test.each(['019b7000-0000-7000-8000-000000000301', null])('a document tells the venue of its warehouse: %s', async (venueId) => {
  const { response } = await ask('/api/audit-log', entries(1).map((entry) => ({ ...entry, venueId })));

  expect(response.json()).toMatchObject({ entries: [{ venueId }] });
});

test('the entries before a known one', async () => {
  const { response, readAuditLog } = await ask(`/api/audit-log?before=${ID.toUpperCase()}`, entries(SHOWN + 1));

  expect(response.statusCode).toBe(200);
  expect(response.headers['cache-control']).toBe('no-store');
  expect(response.json()).toMatchObject({ hasOlder: true });
  expect(readAuditLog.mock.lastCall).toContain(ID);
});

test('before an entry that nobody knows there is nothing', async () => {
  const { response } = await ask(`/api/audit-log?before=${ID}`, undefined);

  expect([response.statusCode, response.json()]).toEqual([404, { error: 'not_found' }]);
});

test.each(['1', '', 'null'])('"%s" is not an entry', async (before) => {
  const { response, readAuditLog } = await ask(`/api/audit-log?before=${before}`, undefined);

  expect([response.statusCode, response.json()]).toEqual([400, { error: 'invalid_request' }]);
  expect(readAuditLog).not.toHaveBeenCalled();
});
