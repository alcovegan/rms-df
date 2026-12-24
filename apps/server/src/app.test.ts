import { afterEach, describe, expect, test, vi } from 'vitest';

import { type App, buildApp } from './app.ts';

const DATABASE_TIME = '2026-12-24T09:15:30.123Z';

let app: App | undefined;

async function startApp(readDatabaseTime: () => Promise<string>): Promise<App> {
  app = await buildApp({ readDatabaseTime });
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
