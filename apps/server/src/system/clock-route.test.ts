import { afterEach, expect, test } from 'vitest';

import { type App, buildApp } from '../app.ts';

let app: App | undefined;

afterEach(async () => {
  await app?.close();
  app = undefined;
});

test('tells the time of the database, and nobody may keep it', async () => {
  app = await buildApp({ readDatabaseTime: async () => '2026-12-24T09:00:00.123Z' });

  const response = await app.inject('/api/clock');

  expect(response.statusCode).toBe(200);
  expect(response.json()).toEqual({ now: '2026-12-24T09:00:00.123Z' });
  expect(response.headers['cache-control']).toBe('no-store');
});

test('without a database there is no right time', async () => {
  app = await buildApp({ readDatabaseTime: () => Promise.reject(new Error('Connection terminated')) });

  const response = await app.inject('/api/clock');

  expect(response.statusCode).toBe(503);
  expect(response.json()).toEqual({ error: 'database_unavailable' });
});
