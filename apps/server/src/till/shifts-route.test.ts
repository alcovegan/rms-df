import { afterEach, expect, test } from 'vitest';

import { type App, buildApp } from '../app.ts';
import type { ExchangeReport } from './exchange.ts';
import type { LoadedShift, LoadedShifts } from './shift-store.ts';
import { AS_ANNA, createOnlyAnna } from '../users/test-support/signed-in.ts';

const SHIFT: LoadedShift = {
  id: '019b7000-0000-7000-8000-000000000001',
  number: 583,
  accountingDay: '2026-12-22',
  openedAt: '2026-12-22T07:00:00.000Z',
  closedAt: null,
  receiptCount: 112,
  total: '84500.05',
};
const CALM: ExchangeReport = {
  state: 'ok',
  lastSuccessAt: '2026-12-24T09:00:00.000Z',
  nextAttemptAt: '2026-12-24T09:05:00.000Z',
};

let app: App | undefined;

afterEach(async () => {
  await app?.close();
  app = undefined;
});

async function ask(readShifts: () => Promise<LoadedShifts>, report: ExchangeReport = CALM) {
  app = await buildApp({
    readDatabaseTime: async () => '2026-12-24T09:00:00.000Z',
    people: createOnlyAnna(),
    shifts: { readShifts, readExchangeReport: () => report },
  });
  return app.inject({ url: '/api/shifts', headers: AS_ANNA });
}

test('returns the shifts and how the exchange is doing', async () => {
  const response = await ask(async () => ({ lastSuccessAt: undefined, shifts: [SHIFT] }));

  expect(response.statusCode).toBe(200);
  expect(response.headers['cache-control']).toBe('no-store');
  expect(response.json()).toEqual({ exchange: CALM, shifts: [SHIFT] });
});

test('a shift without sales has no accounting day', async () => {
  const empty = { ...SHIFT, accountingDay: null, receiptCount: 0, total: '0' };

  expect((await ask(async () => ({ lastSuccessAt: undefined, shifts: [empty] }))).json()).toMatchObject({ shifts: [empty] });
});

test('after a restart the last success comes from the database', async () => {
  const waiting: ExchangeReport = { state: 'waiting', lastSuccessAt: undefined, nextAttemptAt: null };

  const response = await ask(async () => ({ lastSuccessAt: '2026-12-23T21:00:00.000Z', shifts: [] }), waiting);

  expect(response.json()).toMatchObject({ exchange: { state: 'waiting', lastSuccessAt: '2026-12-23T21:00:00.000Z' } });
});

test('RMS that has never had an answer of the till says so', async () => {
  const waiting: ExchangeReport = { state: 'waiting', lastSuccessAt: undefined, nextAttemptAt: null };

  const response = await ask(async () => ({ lastSuccessAt: undefined, shifts: [] }), waiting);

  expect(response.json()).toEqual({ exchange: { state: 'waiting', lastSuccessAt: null, nextAttemptAt: null }, shifts: [] });
});

test('without a database there are no shifts to show', async () => {
  const response = await ask(() => Promise.reject(new Error('Connection terminated')));

  expect(response.statusCode).toBe(503);
  expect(response.json()).toEqual({ error: 'database_unavailable' });
});
