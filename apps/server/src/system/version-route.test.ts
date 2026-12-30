import { afterEach, expect, test } from 'vitest';

import { type App, buildApp } from '../app.ts';

const NUMBER = '776b49af0c1d2e3f4a5b6c7d8e9f001122334455';
const TIME = '2026-12-30T21:05:00.000Z';
const databaseIsAway = () => Promise.reject(new Error('Connection terminated'));

let app: App | undefined;

afterEach(async () => {
  await app?.close();
  app = undefined;
});

test('tells the version also while the database is away, and nobody may keep it', async () => {
  app = await buildApp({ readDatabaseTime: databaseIsAway, version: { number: NUMBER, time: TIME } });

  const response = await app.inject('/api/system/version');

  expect(response.statusCode).toBe(200);
  expect(response.json()).toEqual({ version: NUMBER, versionTime: TIME });
  expect(response.headers['cache-control']).toBe('no-store');
});

test('in development there is neither a number nor a time', async () => {
  app = await buildApp({ readDatabaseTime: databaseIsAway });

  expect((await app.inject('/api/system/version')).json()).toEqual({ version: null, versionTime: null });
});
