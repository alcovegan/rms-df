import { afterEach, describe, expect, test, vi } from 'vitest';

import type { App } from '../app.ts';
import type { DocumentRefusal, RecordDocument } from './document-store.ts';
import { buildStockApp } from './test-support/stock-app.ts';
import { ANNA, ANNAS_SESSION, cookieOf, NOBODYS_SESSION } from '../users/test-support/signed-in.ts';

const RECEIPTS = '/api/goods-receipts';
const STOCKTAKES = '/api/stocktakes';
const CHICKEN = '019b7000-0000-7000-8000-000000000601';
const CREAM = '019b7000-0000-7000-8000-000000000602';
const LINE = { stockItemId: CHICKEN, quantity: '9.5', price: '360' };
const RECEIPT = {
  id: '4b3f5a52-61a7-4c55-9d5e-0c3c0f1f2a10',
  warehouseId: '019b7000-0000-7000-8000-000000000401',
  happenedAt: '2026-12-24T09:00:00.000Z',
  lines: [LINE],
};
const ROW = { stockItemId: CHICKEN, name: 'Куриное филе', unit: 'kg', quantity: '14.5', cost: '5120', averagePrice: '353.10' } as const;

let app: App | undefined;

afterEach(async () => {
  await app?.close();
  app = undefined;
});

interface Sending {
  readonly url?: string;
  /** Undefined: no cookie at all. */
  readonly session?: string | undefined;
}

function recorder(outcome: Awaited<ReturnType<RecordDocument>> = { state: 'recorded', items: [ROW] }) {
  return vi.fn<RecordDocument>().mockResolvedValue(outcome);
}

async function send(recordDocument: RecordDocument, payload: object, { url = RECEIPTS, ...rest }: Sending = {}) {
  app ??= await buildStockApp({ recordDocument });
  const session = 'session' in rest ? rest.session : ANNAS_SESSION;
  return app.inject({ method: 'POST', url, payload, headers: session === undefined ? {} : cookieOf(session) });
}

describe('answers', () => {
  test('a new document is created, a repeated one is not, and both tell what became of the stock', async () => {
    const first = await send(recorder(), RECEIPT);
    await app?.close();
    app = undefined;
    const second = await send(recorder({ state: 'repeated', items: [ROW] }), RECEIPT);

    expect([first.statusCode, second.statusCode]).toEqual([201, 200]);
    expect(first.json()).toEqual({ id: RECEIPT.id, items: [ROW] });
    expect(second.json()).toEqual(first.json());
  });

  test.each(['2026-12-27T11:00:00.000Z', null])('a receipt also tells when the item was counted since: %s', async (countedAfter) => {
    const response = await send(recorder({ state: 'recorded', items: [{ ...ROW, countedAfter }] }), RECEIPT);

    expect(response.json()).toEqual({ id: RECEIPT.id, items: [{ ...ROW, countedAfter }] });
  });

  test.each<[DocumentRefusal, number, string]>([
    ['happens_later', 400, 'invalid_request'],
    ['not_found', 404, 'not_found'],
    ['recorded_differently', 409, 'recorded_differently'],
    ['not_first_stocktake', 409, 'not_first_stocktake'],
    ['before_first_stocktake', 409, 'before_first_stocktake'],
  ])('refused with %s: %d', async (reason, status, error) => {
    const response = await send(recorder({ state: 'refused', reason }), RECEIPT);

    expect(response.statusCode).toBe(status);
    expect(response.json()).toEqual({ error });
  });

  test('a failure of the database does not look like a refusal: the document may be recorded', async () => {
    const response = await send(vi.fn<RecordDocument>().mockRejectedValue(new Error('Query read timeout')), RECEIPT);

    expect(response.statusCode).toBe(503);
    expect(response.json()).toEqual({ error: 'database_unavailable' });
  });
});

describe('who', () => {
  test('the author is the person who is signed in', async () => {
    const recordDocument = recorder();
    await send(recordDocument, RECEIPT);

    expect(recordDocument.mock.lastCall?.[0]).toMatchObject({ id: RECEIPT.id, kind: 'goods_receipt', authorId: ANNA.id });
  });

  test.each([
    ['nobody', undefined],
    ['somebody whose session is over', NOBODYS_SESSION],
    ['not even a token', 'anna'],
  ])('%s records nothing', async (_what, session) => {
    const recordDocument = recorder();
    const response = await send(recordDocument, RECEIPT, { session });

    expect(response.statusCode).toBe(401);
    expect(response.json()).toEqual({ error: 'user_unknown' });
    expect(recordDocument).not.toHaveBeenCalled();
  });

  test('without a database nobody can be recognised, and that is not the fault of the person', async () => {
    app = await buildStockApp({}, { findSession: () => Promise.reject(new Error('Connection terminated')) });

    expect((await send(recorder(), RECEIPT)).statusCode).toBe(503);
  });
});

describe('content', () => {
  const lines = (count: number) => Array.from({ length: count }, () => LINE);

  test.each<[string, object, string?]>([
    ['a quantity of nothing', { lines: [{ ...LINE, quantity: '0' }] }],
    ['four decimal places', { lines: [{ ...LINE, quantity: '1.0005' }] }],
    ['a number instead of a text', { lines: [{ ...LINE, quantity: 9.5 }] }],
    ['a tenth of a kopeck', { lines: [{ ...LINE, price: '360.005' }] }],
    ['no price', { lines: [{ ...LINE, price: undefined }] }],
    ['no lines', { lines: [] }],
    ['too many lines', { lines: lines(201) }],
    ['a moment without a zone', { happenedAt: '2026-12-24T09:00:00' }],
    ['a year that PostgreSQL does not know', { happenedAt: '0000-01-01T00:00:00Z' }],
    ['a moment right before the year 2000', { happenedAt: '1999-12-31T23:59:59.999Z' }],
    ['a moment before the year 2000 that says 2000 in its own zone', { happenedAt: '2000-01-01T00:00:00+03:00' }],
    ['a moment whose year has five digits in UTC', { happenedAt: '9999-12-31T23:59:59-01:00' }],
    ['an id that is not a UUID', { id: '1' }],
    ['one item twice in a stocktake', { lines: [LINE, LINE] }, STOCKTAKES],
    ['one item twice in two spellings', { lines: [LINE, { ...LINE, stockItemId: CHICKEN.toUpperCase() }] }, STOCKTAKES],
  ])('%s is refused', async (_what, change, url = RECEIPTS) => {
    const recordDocument = recorder();
    const response = await send(recordDocument, { ...RECEIPT, ...change }, { url });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({ error: 'invalid_request' });
    expect(recordDocument).not.toHaveBeenCalled();
  });

  test.each<[string, object, string?]>([
    ['one item twice in a receipt', { lines: [LINE, { ...LINE, price: '362.5' }] }],
    ['two hundred lines', { lines: lines(200) }],
    ['the first moment of the year 2000', { happenedAt: '2000-01-01T00:00:00Z' }],
    ['goods for nothing', { lines: [{ ...LINE, price: '0' }] }],
    ['a counted quantity of zero', { lines: [{ ...LINE, quantity: '0' }] }, STOCKTAKES],
  ])('%s is accepted', async (_what, change, url = RECEIPTS) => {
    expect((await send(recorder(), { ...RECEIPT, ...change }, { url })).statusCode).toBe(201);
  });
});

test('the lines keep their order', async () => {
  const recordDocument = recorder();
  await send(recordDocument, { ...RECEIPT, lines: [{ ...LINE, stockItemId: CREAM }, LINE] });

  expect(recordDocument.mock.lastCall?.[0].lines.map(({ stockItemId }) => stockItemId)).toEqual([CREAM, CHICKEN]);
});
