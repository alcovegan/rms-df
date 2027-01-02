import { subscribe, unsubscribe } from 'node:diagnostics_channel';

import type { FastifyInstance } from 'fastify';
import { afterEach, expect, test, vi } from 'vitest';

import type { App, PeopleOptions } from '../app.ts';
import type { InvitationOutcome } from './invitation-store.ts';
import type { PersonOutcome } from './person-store.ts';
import { BORIS, BORIS_SESSION, buildPeopleApp, VERA, VERAS_SESSION } from './test-support/people-app.ts';
import { cookieOf, NO_ROLE } from './test-support/signed-in.ts';
import { createToken } from './token.ts';

const ID = '4b3f5a52-61a7-4c55-9d5e-0c3c0f1f2a10';
const ANNA = { id: ID, name: '  Анна   Волкова ', position: 'повар ', phone: '8 (900) 765-43-21' };
const TIDY = { id: ID, name: 'Анна Волкова', position: 'повар', phone: '+79007654321' };
const SEEN = { name: 'Анна  Волкова', position: 'повар', phone: null };
const CORRECTED = { name: 'Анна', position: 'повар', phone: '+7 900 7654321', seen: SEEN };

let app: App | undefined;

afterEach(async () => {
  await app?.close();
  app = undefined;
});

interface Sending {
  readonly payload?: object;
  readonly headers?: Record<string, string>;
  readonly outcome?: PersonOutcome;
  readonly invitation?: InvitationOutcome;
}

async function send(method: 'POST' | 'PUT', url: string, { payload = {}, headers = cookieOf(VERAS_SESSION), outcome = { state: 'recorded' }, invitation = { state: 'refused', reason: 'phone_missing' } }: Sending = {}) {
  await app?.close();
  const addPerson = vi.fn<PeopleOptions['addPerson']>().mockResolvedValue(outcome);
  const correctPerson = vi.fn<PeopleOptions['correctPerson']>().mockResolvedValue(outcome);
  const giveInvitation = vi.fn<PeopleOptions['giveInvitation']>().mockResolvedValue(invitation);
  app = await buildPeopleApp({ addPerson, correctPerson, giveInvitation });
  const response = await app.inject({ method, url, payload, headers });
  return { status: response.statusCode, body: response.json<unknown>(), addPerson, correctPerson, giveInvitation };
}

test('an owner adds a person, with the spaces and the number put in order', async () => {
  const { status, body, addPerson } = await send('POST', '/api/users', { payload: ANNA });
  expect([status, body]).toEqual([201, { id: ID }]);
  expect(addPerson).toHaveBeenCalledExactlyOnceWith(expect.objectContaining(TIDY), VERA.id);
  expect((await send('POST', '/api/users', { payload: ANNA, outcome: { state: 'repeated' } })).status).toBe(200);
});

test('an owner corrects a person, and what was seen goes on as it was sent', async () => {
  const { status, body, correctPerson } = await send('PUT', `/api/users/${ID}`, { payload: CORRECTED });
  expect([status, body]).toEqual([200, { id: ID }]);
  expect(correctPerson).toHaveBeenCalledTimes(1);
  expect(correctPerson.mock.lastCall?.[0]).toMatchObject({ id: ID, wanted: { name: 'Анна', position: 'повар', phone: '+79007654321' }, seen: SEEN });
  expect(correctPerson.mock.lastCall?.[1]).toBe(VERA.id);
});

test('an owner gives a link', async () => {
  const invitation = { token: createToken(), expiresAt: '2027-01-04T10:00:00.000Z' };
  const { status, body, giveInvitation } = await send('POST', `/api/users/${ID}/invitations`, { invitation: { state: 'given', ...invitation } });
  expect([status, body]).toEqual([201, invitation]);
  expect(giveInvitation).toHaveBeenCalledExactlyOnceWith(ID, VERA.id);
});

test.each<[PersonOutcome, number, string]>([
  [{ state: 'refused', reason: 'recorded_differently' }, 409, 'recorded_differently'],
  [{ state: 'refused', reason: 'phone_taken' }, 409, 'phone_taken'],
  [{ state: 'refused', reason: 'changed_meanwhile' }, 409, 'changed_meanwhile'],
  [{ state: 'refused', reason: 'not_found' }, 404, 'not_found'],
])('%j is answered with %d', async (outcome, status, error) => {
  expect(await send('PUT', `/api/users/${ID}`, { payload: CORRECTED, outcome })).toMatchObject({ status, body: { error } });
});

test('without a phone there is no link, and for nobody neither', async () => {
  expect(await send('POST', `/api/users/${ID}/invitations`)).toMatchObject({ status: 409, body: { error: 'phone_missing' } });
  expect(await send('POST', `/api/users/${ID}/invitations`, { invitation: { state: 'refused', reason: 'not_found' } })).toMatchObject({ status: 404 });
});

test.each([
  ['an empty name', { name: ' ' }],
  ['a name of 101 characters', { name: 'а'.repeat(101) }],
  ['a line break in the position', { position: 'повар\nкафе' }],
  ['a number that is none', { phone: '12345' }],
  ['no number', { phone: null }],
])('%s is wrong', async (_what, change) => {
  const { status, body, addPerson } = await send('POST', '/api/users', { payload: { ...ANNA, ...change } });
  expect([status, body]).toEqual([400, { error: 'invalid_request' }]);
  expect(addPerson).not.toHaveBeenCalled();
});

const ROUTES = [
  ['POST', '/api/users', ANNA],
  ['PUT', `/api/users/${ID}`, CORRECTED],
  ['POST', `/api/users/${ID}/invitations`, {}],
] as const;

test.each(ROUTES)('%s %s is only for an owner', async (method, url, payload) => {
  const others: [Record<string, string>, number, string][] = [
    [cookieOf(BORIS_SESSION), 403, 'owner_only'],
    [cookieOf(createToken()), 401, 'user_unknown'],
    // Whoever only says that they are the owner could make a link for the owner and sign in with it.
    [{ 'x-rms-user': VERA.id }, 401, 'user_unknown'],
    [{}, 401, 'user_unknown'],
  ];
  for (const [headers, status, error] of others) {
    const answer = await send(method, url, { payload, headers });
    expect([answer.status, answer.body]).toEqual([status, { error }]);
    for (const write of [answer.addPerson, answer.correctPerson, answer.giveInvitation]) expect(write).not.toHaveBeenCalled();
  }
});

test('everybody who works here is listed', async () => {
  app = await buildPeopleApp({}, { readUsers: async () => [{ ...VERA, access: 'active', ...NO_ROLE }, { ...BORIS, access: 'none', ...NO_ROLE }] });
  const response = await app.inject({ url: '/api/users', headers: cookieOf(VERAS_SESSION) });
  expect(response.json()).toMatchObject({ users: [{ ...VERA, access: 'active' }, { ...BORIS, access: 'none' }] });
});

test('the addresses need the section of the employees: to see it, and to decide about it', async () => {
  const declarations = new Map<string, unknown>();
  const watch = (message: unknown): void => {
    (message as { fastify: FastifyInstance }).fastify.addHook('onRoute', ({ method, url, config }) => void declarations.set(`${[method].flat().join()} ${url}`, config?.access));
  };
  subscribe('fastify.initialization', watch);
  try {
    app = await buildPeopleApp();
  } finally {
    unsubscribe('fastify.initialization', watch);
  }
  expect(declarations.get('GET /api/users')).toMatchObject({ section: 'employees_and_roles', level: 'sees' });
  const deciding = ['POST /api/users', 'PUT /api/users/:id', 'POST /api/users/:id/invitations'];
  expect(deciding.map((address) => declarations.get(address))).toMatchObject(deciding.map(() => ({ section: 'employees_and_roles', level: 'decides' })));
});
