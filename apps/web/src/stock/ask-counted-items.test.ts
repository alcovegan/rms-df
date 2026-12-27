import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { askCountedItems, serverTime } from './ask-counted-items.ts';

const PHONE = new Date('2026-12-27T18:00:00.000Z');
/** The phone is two hours fast. */
const SERVER = '2026-12-27T16:00:00.000Z';
const CHICKEN = { stockItemId: 'chicken', openedAt: '2026-12-24T07:00:00.000Z', lastCountedAt: null };

beforeEach(() => void vi.useFakeTimers({ now: PHONE }));
afterEach(() => void vi.useRealTimers());

function serverSaying(body: unknown, status = 200) {
  return vi.fn<typeof fetch>(async () => Response.json(body, { status }));
}

test('the items of the warehouse, and what time it is for the server, also some minutes later', async () => {
  const request = serverSaying({ now: SERVER, items: [CHICKEN] });

  const answer = await askCountedItems(request, 'a warehouse');

  expect(request.mock.lastCall?.[0]).toBe('/api/warehouses/a%20warehouse/counted-items');
  expect(answer).toMatchObject({ state: 'answered', data: { warehouseId: 'a warehouse', items: [CHICKEN] } });
  if (answer.state !== 'answered') return;
  expect(serverTime(answer.data).toISOString()).toBe(SERVER);
  vi.advanceTimersByTime(5 * 60_000);
  expect(serverTime(answer.data).toISOString()).toBe('2026-12-27T16:05:00.000Z');
});

test('without a warehouse nobody is asked', async () => {
  const request = serverSaying({});

  expect(await askCountedItems(request, '')).toMatchObject({ state: 'answered', data: { items: [] } });
  expect(request).not.toHaveBeenCalled();
});

test.each([
  ['an answer about something else', { items: [{ stockItemId: 'chicken', name: 'Куриное филе', quantity: '14.5' }] }, 200],
  ['an error', { error: 'internal_error' }, 500],
])('%s is no answer', async (_what, body, status) => {
  expect((await askCountedItems(serverSaying(body, status), 'pizza')).state).toBe('server-down');
});
