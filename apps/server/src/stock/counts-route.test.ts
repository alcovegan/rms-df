import { afterEach, describe, expect, test, vi } from 'vitest';

import type { App, CountsOptions } from '../app.ts';
import type { ShownCount } from './count-reader.ts';
import type { RecordCount } from './count-store.ts';
import type { DocumentRefusal } from './document-store.ts';
import { buildCountsApp } from './test-support/counts-app.ts';
import { ANNA, ANNAS_SESSION, AS_ANNA, cookieOf, NOBODYS_SESSION } from '../users/test-support/signed-in.ts';

const COUNTS = '/api/stock-counts';
const CHICKEN = '019b7000-0000-7000-8000-000000000601';
const CREAM = '019b7000-0000-7000-8000-000000000602';
const WAREHOUSE = '019b7000-0000-7000-8000-000000000401';
const LINE = { stockItemId: CHICKEN, quantity: '3.2' };
const COUNT = { id: '4b3f5a52-61a7-4c55-9d5e-0c3c0f1f2a10', warehouseId: WAREHOUSE, happenedAt: '2026-12-26T09:00:00.000Z', lines: [LINE] };
const FOUND = { bookQuantity: '4', quantityDifference: '-0.8', costDifference: '-282.4827586207' };
const ITEM = { stockItemId: CHICKEN, name: 'Куриное филе', unit: 'kg', kind: 'goods' } as const;
const ROW = { ...ITEM, quantity: '3.2', cost: '1129.9310344827', averagePrice: '353.10', ...FOUND };

let app: App | undefined;

afterEach(async () => {
  await app?.close();
  app = undefined;
});

async function start(changes: Partial<CountsOptions>): Promise<App> {
  await app?.close();
  app = await buildCountsApp(changes);
  return app;
}
function recorder(outcome: Awaited<ReturnType<RecordCount>> = { state: 'recorded', items: [ROW] }) {
  return vi.fn<RecordCount>().mockResolvedValue(outcome);
}
async function send(recordCount: RecordCount, payload: object, session = ANNAS_SESSION) {
  return (await start({ recordCount })).inject({ method: 'POST', url: COUNTS, payload, headers: cookieOf(session) });
}
async function ask(url: string, changes: Partial<CountsOptions>) {
  const { statusCode, headers, json } = await (await start(changes)).inject({ url: url, headers: AS_ANNA });
  return { status: statusCode, cache: headers['cache-control'], body: json<unknown>() };
}

describe('recording a count', () => {
  test('a new one is created, a repeated one is not, and only now the figures of the books are told', async () => {
    const recordCount = recorder();
    const first = await send(recordCount, COUNT);
    const second = await send(recorder({ state: 'repeated', items: [ROW] }), COUNT);

    expect([first.statusCode, second.statusCode]).toEqual([201, 200]);
    expect(first.json()).toEqual({ id: COUNT.id, items: [ROW] });
    expect(second.json()).toEqual(first.json());
    expect(recordCount.mock.lastCall?.[0]).toMatchObject({ id: COUNT.id, warehouseId: WAREHOUSE, authorId: ANNA.id });
  });

  test.each<[DocumentRefusal, number, string]>([
    ['happens_later', 400, 'invalid_request'],
    ['not_found', 404, 'not_found'],
    ['recorded_differently', 409, 'recorded_differently'],
    ['no_opening_balance', 409, 'no_opening_balance'],
  ])('refused with %s: %d and nothing beside the reason', async (reason, status, error) => {
    const response = await send(recorder({ state: 'refused', reason }), COUNT);

    expect(response.statusCode).toBe(status);
    expect(response.json()).toEqual({ error });
  });

  test('an unknown person records nothing', async () => {
    const recordCount = recorder();

    expect((await send(recordCount, COUNT, NOBODYS_SESSION)).statusCode).toBe(401);
    expect(recordCount).not.toHaveBeenCalled();
  });

  test('a failure of the database does not look like a refusal: the count may be recorded', async () => {
    const response = await send(vi.fn<RecordCount>().mockRejectedValue(new Error('Query read timeout')), COUNT);

    expect([response.statusCode, response.json()]).toEqual([503, { error: 'database_unavailable' }]);
  });

  const lines = (count: number) => Array.from({ length: count }, (_, index) => ({ ...LINE, stockItemId: `019b7000-0000-7000-8000-${String(index).padStart(12, '0')}` }));

  test.each<[string, object]>([
    ['less than nothing', { lines: [{ ...LINE, quantity: '-1' }] }],
    ['four decimal places', { lines: [{ ...LINE, quantity: '1.0005' }] }],
    ['no quantity', { lines: [{ stockItemId: CHICKEN }] }],
    ['no lines', { lines: [] }],
    ['too many lines', { lines: lines(201) }],
    ['one item twice', { lines: [LINE, { ...LINE, stockItemId: CHICKEN.toUpperCase() }] }],
  ])('%s is refused', async (_what, change) => {
    const recordCount = recorder();
    const response = await send(recordCount, { ...COUNT, ...change });

    expect([response.statusCode, response.json()]).toEqual([400, { error: 'invalid_request' }]);
    expect(recordCount).not.toHaveBeenCalled();
  });

  test('nothing, two hundred lines and an order of its own are fine', async () => {
    const recordCount = recorder();

    expect((await send(recordCount, { ...COUNT, lines: lines(200) })).statusCode).toBe(201);
    await send(recordCount, { ...COUNT, lines: [{ stockItemId: CREAM, quantity: '0' }, LINE] });
    expect(recordCount.mock.lastCall?.[0].lines.map(({ stockItemId, quantity }) => [stockItemId, quantity.toString()])).toEqual([[CREAM, '0'], [CHICKEN, '3.2']]);
  });
});

describe('the sheet', () => {
  const url = `/api/warehouses/${WAREHOUSE}/count-sheet`;

  test('names what there is to be counted, and whatever else is known about it stays in the server', async () => {
    const answer = await ask(url, { readCountSheet: async () => [{ ...ITEM, ...FOUND, quantity: '4', isBelowZero: true }] });

    expect(answer).toEqual({ status: 200, cache: 'no-store', body: { items: [ITEM] } });
  });

  test('of an unknown warehouse there is none', async () => {
    expect(await ask(url, { readCountSheet: async () => undefined })).toMatchObject({ status: 404, body: { error: 'not_found' } });
    expect(await ask('/api/warehouses/1/count-sheet', {})).toMatchObject({ status: 400 });
  });
});

describe('when the items were opened and counted last', () => {
  const url = `/api/warehouses/${WAREHOUSE}/counted-items`;
  const NOW = '2026-12-27T16:00:00.000Z';
  const COUNTED = { stockItemId: CHICKEN, openedAt: '2026-12-24T07:00:00.000Z', lastCountedAt: null };

  test('comes with the time of the database, and whatever else is known about an item stays in the server', async () => {
    const answer = await ask(url, { readCountedItems: async () => ({ now: NOW, items: [{ ...COUNTED, ...FOUND, quantity: '4' }] }) });

    expect(answer).toEqual({ status: 200, cache: 'no-store', body: { now: NOW, items: [COUNTED] } });
  });

  test('of an unknown warehouse nobody knows it', async () => {
    expect(await ask(url, { readCountedItems: async () => undefined })).toMatchObject({ status: 404, body: { error: 'not_found' } });
    expect(await ask('/api/warehouses/1/counted-items', {})).toMatchObject({ status: 400 });
  });

  test('without a database that is no answer about the warehouse', async () => {
    expect(await ask(url, { readCountedItems: () => Promise.reject(new Error('Query read timeout')) })).toMatchObject({ status: 503, body: { error: 'database_unavailable' } });
  });
});

describe('a recorded count', () => {
  const SHOWN: ShownCount = {
    id: COUNT.id,
    warehouseId: WAREHOUSE,
    warehouseName: 'Склад пиццы на Речной',
    happenedAt: COUNT.happenedAt,
    userName: ANNA.name,
    lines: [{ lineNumber: 1, ...ITEM, counted: '3.2', ...FOUND, atRecording: { bookQuantity: '14.5', quantityDifference: '-11.3', costDifference: '-3990.07' } }],
    shortageCost: '282.4827586207',
    surplusCost: '0',
  };

  test('tells the figures of now and those of the recording', async () => {
    expect(await ask(`${COUNTS}/${COUNT.id}`, { readCount: async () => SHOWN })).toEqual({ status: 200, cache: 'no-store', body: SHOWN });
  });

  test('that nobody knows is not there', async () => {
    expect(await ask(`${COUNTS}/${COUNT.id}`, { readCount: async () => undefined })).toMatchObject({ status: 404, body: { error: 'not_found' } });
  });
});
