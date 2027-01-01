import { afterEach, describe, expect, test, vi } from 'vitest';

import type { App } from '../app.ts';
import type { RecordDocument } from '../stock/document-store.ts';
import { BORIS, BORIS_SESSION, buildPeopleApp, VERA, VERAS_SESSION } from './test-support/people-app.ts';
import { cookieOf } from './test-support/signed-in.ts';
import { createToken } from './token.ts';

const RECEIPT = {
  id: '4b3f5a52-61a7-4c55-9d5e-0c3c0f1f2a10',
  warehouseId: '019b7000-0000-7000-8000-000000000401',
  happenedAt: '2026-12-24T09:00:00.000Z',
  lines: [{ stockItemId: '019b7000-0000-7000-8000-000000000601', quantity: '9.5', price: '360' }],
};

let app: App | undefined;

afterEach(async () => {
  await app?.close();
  app = undefined;
});

async function record(headers: Record<string, string>, payload: object | string = RECEIPT) {
  const recordDocument = vi.fn<RecordDocument>().mockResolvedValue({ state: 'recorded', items: [] });
  app = await buildPeopleApp({}, { recordDocument });
  const response = await app.inject({ method: 'POST', url: '/api/goods-receipts', headers: { 'content-type': 'application/json', ...headers }, payload });
  return { status: response.statusCode, body: response.json<unknown>(), recordDocument };
}

test('the author is the person of the session', async () => {
  const { status, recordDocument } = await record(cookieOf(VERAS_SESSION));
  expect(status).toBe(201);
  expect(recordDocument.mock.lastCall?.[0]).toMatchObject({ authorId: VERA.id });
});

test('the page may say for whom it acts, as long as that is the person of the session', async () => {
  expect((await record({ ...cookieOf(VERAS_SESSION), 'x-rms-user': VERA.id.toUpperCase() })).status).toBe(201);
});

test.each([BORIS.id, 'anna', ''])('a page that acts for somebody else (%j) records nothing, whatever it has sent', async (named) => {
  for (const payload of [RECEIPT, '{']) {
    const { status, body, recordDocument } = await record({ ...cookieOf(VERAS_SESSION), 'x-rms-user': named }, payload);
    expect([status, body]).toEqual([401, { error: 'user_changed' }]);
    expect(recordDocument).not.toHaveBeenCalled();
    await app?.close();
  }
});

test.each([['one that is over', createToken()], ['no token at all', 'x'.repeat(5_000)]])('with %s nobody gets in, and a name in the header does not help', async (_what, session) => {
  const { status, body, recordDocument } = await record({ ...cookieOf(session), 'x-rms-user': VERA.id });
  expect([status, body]).toEqual([401, { error: 'user_unknown' }]);
  expect(recordDocument).not.toHaveBeenCalled();
});

test('a session that is over does not show anything either', async () => {
  app = await buildPeopleApp();
  const response = await app.inject({ url: '/api/warehouses', headers: cookieOf(createToken()) });
  expect([response.statusCode, response.json(), response.headers['cache-control']]).toEqual([401, { error: 'user_unknown' }, 'no-store']);
});

describe('without a database', () => {
  const findSession = () => Promise.reject(new Error('Connection terminated'));

  test('nobody can be recognised, and that does not look like the end of the session', async () => {
    app = await buildPeopleApp({ findSession });
    const response = await app.inject({ url: '/api/warehouses', headers: cookieOf(VERAS_SESSION) });
    expect([response.statusCode, response.json()]).toEqual([503, { error: 'database_unavailable' }]);
  });

  test('what works without a session asks nobody', async () => {
    app = await buildPeopleApp({ findSession });
    const answers: unknown[] = [];
    for (const url of ['/api/system/status', '/api/system/version', '/api/openapi.json']) answers.push((await app.inject({ url, headers: cookieOf(VERAS_SESSION) })).statusCode);
    expect(answers).toEqual([200, 200, 200]);
  });
});

test('an unknown address is unknown, also with a session that is over', async () => {
  app = await buildPeopleApp();
  for (const headers of [{}, cookieOf(createToken()), cookieOf(BORIS_SESSION)]) {
    expect((await app.inject({ url: '/api/nothing-here', headers })).statusCode).toBe(404);
    expect((await app.inject({ method: 'POST', url: '/api/warehouses-of-nobody', headers })).statusCode).toBe(404);
  }
});
