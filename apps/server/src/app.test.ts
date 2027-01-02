import { afterEach, describe, expect, test, vi } from 'vitest';
import { z } from 'zod';

import { type App, buildApp } from './app.ts';
import { AS_ANNA, createOnlyAnna } from './users/test-support/signed-in.ts';

const DATABASE_TIME = '2026-12-24T09:15:30.123Z';
/** For the routes that the tests add: every route has to declare something. */
const ANY_ACCESS = { access: { section: 'system', level: 'sees', place: 'none' } } as const;

let app: App | undefined;

async function startApp(readDatabaseTime: () => Promise<string>): Promise<App> {
  app = await buildApp({ readDatabaseTime, people: createOnlyAnna() });
  return app;
}

afterEach(async () => {
  await app?.close();
  app = undefined;
});

describe('GET /api/system/status', () => {
  test('returns the time of the database', async () => {
    const server = await startApp(async () => DATABASE_TIME);

    const response = await server.inject('/api/system/status');

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ databaseTime: DATABASE_TIME });
  });

  test('says that the database is unavailable and does not reveal why', async () => {
    const server = await startApp(async () => {
      throw new Error('connect ECONNREFUSED 127.0.0.1:14812');
    });

    const response = await server.inject('/api/system/status');

    expect(response.statusCode).toBe(503);
    expect(response.json()).toEqual({ error: 'database_unavailable' });
  });

  test('works again as soon as the database is back', async () => {
    const readDatabaseTime = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(new Error('the database is starting up'))
      .mockResolvedValue(DATABASE_TIME);
    const server = await startApp(readDatabaseTime);

    const during = await server.inject('/api/system/status');
    const after = await server.inject('/api/system/status');

    expect([during.statusCode, after.statusCode]).toEqual([503, 200]);
  });

  test('is never cached: an old time would look like a working system', async () => {
    const server = await startApp(async () => DATABASE_TIME);

    const response = await server.inject('/api/system/status');

    expect(response.headers['cache-control']).toBe('no-store');
  });
});

test('an answer that breaks the described format becomes an error, not wrong data', async () => {
  const server = await startApp(async () => 'yesterday');

  const response = await server.inject('/api/system/status');

  expect(response.statusCode).toBe(500);
  expect(response.json()).toEqual({ error: 'internal_error' });
});

test('an unknown address answers in the same format as other errors', async () => {
  const server = await startApp(async () => DATABASE_TIME);

  const response = await server.inject('/api/nothing-here');

  expect(response.statusCode).toBe(404);
  expect(response.json()).toEqual({ error: 'not_found' });
});

test('the OpenAPI description is generated from the code', async () => {
  const server = await startApp(async () => DATABASE_TIME);

  const response = await server.inject('/api/openapi.json');

  expect(response.json()).toMatchObject({
    openapi: '3.1.0',
    paths: { '/api/system/status': { get: { responses: { 200: {}, 503: {} } } } },
    components: { schemas: { SystemStatus: { properties: { databaseTime: { type: 'string' } } } } },
  });
});

describe('mistakes of the client', () => {
  /** No route takes data yet, so the test brings one of its own. */
  async function startWithInput(): Promise<App> {
    const server = await startApp(async () => DATABASE_TIME);
    const schema = { body: z.object({ amount: z.string() }) };
    server.post('/api/probe', { schema, config: ANY_ACCESS }, (request) => request.body);
    return server;
  }
  const post = (server: App, payload: string, type = 'application/json') =>
    server.inject({ method: 'POST', url: '/api/probe', headers: { ...AS_ANNA, 'content-type': type }, payload });

  test('correct data is accepted', async () => {
    const response = await post(await startWithInput(), '{"amount":"1.5"}');

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ amount: '1.5' });
  });

  test.each([
    ['data that does not fit the described format', '{"amount":5}', 'application/json', 400],
    ['broken JSON', '{"amount":', 'application/json', 400],
    ['an unknown type of data', 'amount=5', 'text/csv', 415],
    ['too much data', `{"amount":"${'1'.repeat(1_100_000)}"}`, 'application/json', 413],
  ])('%s is an invalid request, not a failure of the server', async (_name, payload, type, status) => {
    const response = await post(await startWithInput(), payload, type);

    expect(response.statusCode).toBe(status);
    expect(response.json()).toEqual({ error: 'invalid_request' });
  });

  test('broken JSON sent to an address without a handler', async () => {
    const server = await startApp(async () => DATABASE_TIME);

    const response = await server.inject({
      method: 'POST',
      url: '/api/nothing-here',
      headers: { 'content-type': 'application/json' },
      payload: '{',
    });

    expect(response.statusCode).toBeLessThan(500);
    expect(['invalid_request', 'not_found']).toContain(response.json<{ error: string }>().error);
  });

  test('an address that cannot be read', async () => {
    const server = await startApp(async () => DATABASE_TIME);

    const response = await server.inject('/api/%');

    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({ error: 'invalid_request' });
  });
});

test('a failure inside a handler does not reveal its reason', async () => {
  const server = await startApp(async () => DATABASE_TIME);
  server.get('/api/probe', { config: ANY_ACCESS }, () => {
    throw new Error('password of the database is wrong');
  });

  const response = await server.inject({ url: '/api/probe', headers: AS_ANNA });

  expect(response.statusCode).toBe(500);
  expect(response.json()).toEqual({ error: 'internal_error' });
});
