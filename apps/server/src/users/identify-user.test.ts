import { subscribe, unsubscribe } from 'node:diagnostics_channel';

import type { FastifyInstance, RouteOptions } from 'fastify';
import { afterEach, describe, expect, test, vi } from 'vitest';

import { type App, buildApp } from '../app.ts';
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

/** Fastify announces the server before it has any routes. */
async function startAndListRoutes(): Promise<{ readonly server: App; readonly routes: RouteOptions[] }> {
  const routes: RouteOptions[] = [];
  const watch = (message: unknown): void => {
    (message as { fastify: FastifyInstance }).fastify.addHook('onRoute', (route) => void routes.push(route));
  };
  subscribe('fastify.initialization', watch);
  try {
    app = await buildPeopleApp();
  } finally {
    unsubscribe('fastify.initialization', watch);
  }
  return { server: app, routes };
}

const OPEN = [
  'DELETE /api/session',
  'GET /api/openapi.json',
  'GET /api/session',
  'GET /api/system/status',
  'GET /api/system/version',
  'POST /api/invitations/accept',
  'POST /api/invitations/look',
  'POST /api/session',
];

test('only these routes work without signing in, every other one is closed, whoever the header names', async () => {
  const { server, routes } = await startAndListRoutes();
  const nameOf = ({ method, url }: RouteOptions) => `${[method].flat().join()} ${url}`;
  const ofPeople = routes.filter(({ method }) => method !== 'HEAD');
  expect(new Set(ofPeople.filter(({ config }) => config?.isOpen).map(nameOf))).toEqual(new Set(OPEN));
  const answers = new Map<string, unknown>();
  for (const route of routes.filter(({ config }) => !config?.isOpen)) {
    for (const method of [route.method].flat()) {
      const response = await server.inject({ method: method as 'GET', url: route.url, headers: { 'x-rms-user': VERA.id } });
      answers.set(`${method} ${route.url}`, response.statusCode);
    }
  }
  expect(answers.size).toBeGreaterThan(5);
  expect([...answers].filter(([, status]) => status !== 401)).toEqual([]);
});

test('a route that somebody adds later is closed as well, and so is a server that knows nobody', async () => {
  const config = { access: { section: 'system', level: 'sees', place: 'none' } } as const;
  for (const build of [() => buildPeopleApp(), () => buildApp({ readDatabaseTime: async () => '2027-01-01T10:00:00.000Z' })]) {
    app = await build();
    app.get('/api/later', { config }, () => 'later');
    expect((await app.inject('/api/later')).statusCode).toBe(401);
    expect((await app.inject({ url: '/api/later', headers: cookieOf(createToken()) })).statusCode).toBe(401);
    await app.close();
  }
});
