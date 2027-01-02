import { afterEach, expect, test, vi } from 'vitest';

import type { App, PeopleOptions } from '../app.ts';
import { TooBusyError } from './password-queue.ts';
import type { SignInOutcome, SigningIn } from './session-store.ts';
import { BORIS_SESSION, buildPeopleApp, VERA, VERAS_SESSION } from './test-support/people-app.ts';
import { cookieOf } from './test-support/signed-in.ts';
import { createToken } from './token.ts';

const NEW_SESSION = createToken();
const LINK = createToken();

let app: App | undefined;

afterEach(async () => {
  await app?.close();
  app = undefined;
});

async function send(method: 'POST' | 'GET' | 'DELETE', url: string, people: Partial<PeopleOptions>, { payload, headers = {} }: { payload?: object; headers?: Record<string, string> } = {}) {
  await app?.close();
  app = await buildPeopleApp(people);
  const response = await app.inject({ method, url, headers, ...(payload && { payload }) });
  return { status: response.statusCode, body: response.body === '' ? undefined : response.json<unknown>(), headers: response.headers };
}

const signInWith = (outcome: SignInOutcome) => vi.fn<(attempt: SigningIn) => Promise<SignInOutcome>>().mockResolvedValue(outcome);
const ENTERED = { phone: '8 900 1234567', password: ' с пробелами ' };

test('signing in gives the cookie, and the token is nowhere else', async () => {
  const signIn = signInWith({ state: 'signed_in', user: VERA, token: NEW_SESSION });
  const { status, body, headers } = await send('POST', '/api/session', { signIn }, { payload: ENTERED, headers: cookieOf(BORIS_SESSION) });
  expect(status).toBe(200);
  expect(body).toMatchObject({ user: VERA });
  expect(headers['set-cookie']).toBe(`rms_session=${NEW_SESSION}; Max-Age=2592000; Path=/; HttpOnly; SameSite=Lax`);
  expect(headers['cache-control']).toBe('no-store');
  expect(signIn).toHaveBeenCalledExactlyOnceWith({ ...ENTERED, earlierSession: BORIS_SESSION });
});

test('over HTTPS the cookie goes nowhere else', async () => {
  const signIn = signInWith({ state: 'signed_in', user: VERA, token: NEW_SESSION });
  expect((await send('POST', '/api/session', { signIn, isSecure: true }, { payload: ENTERED })).headers['set-cookie']).toMatch(/; Secure$/);
});

test('a wrong number or password gives no cookie', async () => {
  const { status, body, headers } = await send('POST', '/api/session', { signIn: signInWith({ state: 'refused', reason: 'wrong_phone_or_password' }) }, { payload: ENTERED });
  expect([status, body]).toEqual([401, { error: 'wrong_phone_or_password' }]);
  expect(headers['set-cookie']).toBeUndefined();
});

test('whoever has to wait is told how long', async () => {
  const { status, body, headers } = await send('POST', '/api/session', { signIn: signInWith({ state: 'refused', reason: 'too_many_attempts', retryAfterSeconds: 42 }) }, { payload: ENTERED });
  expect([status, body, headers['retry-after']]).toEqual([429, { error: 'too_many_attempts', retryAfterSeconds: 42 }, '42']);
});

test.each([{}, { phone: '+79001234567' }, { phone: 1, password: 'rms-training' }, { phone: null, password: null }])('%j is no attempt', async (payload) => {
  expect(await send('POST', '/api/session', {}, { payload })).toMatchObject({ status: 400, body: { error: 'invalid_request' } });
});

test('who is signed in', async () => {
  expect(await send('GET', '/api/session', {}, { headers: cookieOf(VERAS_SESSION) })).toMatchObject({ status: 200, body: { user: VERA } });
});

test.each([['no session', {}], ['a session that is over', cookieOf(createToken())]])('with %s nobody is signed in, and the cookie of another tab stays', async (_what, headers) => {
  const answer = await send('GET', '/api/session', {}, { headers });
  expect(answer).toMatchObject({ status: 401, body: { error: 'user_unknown' } });
  expect(answer.headers['set-cookie']).toBeUndefined();
});

test('signing out ends the session in the database and in the browser', async () => {
  const endSession = vi.fn<(token: string) => Promise<void>>().mockResolvedValue();
  const { status, headers } = await send('DELETE', '/api/session', { endSession }, { headers: cookieOf(VERAS_SESSION) });
  expect(status).toBe(204);
  expect(headers['set-cookie']).toMatch(/^rms_session=; Max-Age=0; /);
  expect(endSession).toHaveBeenCalledExactlyOnceWith(VERAS_SESSION);
});

test('nobody can sign out as well', async () => {
  expect((await send('DELETE', '/api/session', {})).status).toBe(204);
});

test('without a database nobody is told that they are signed out', async () => {
  const endSession = () => Promise.reject(new Error('Connection terminated'));
  const { status, headers } = await send('DELETE', '/api/session', { endSession }, { headers: cookieOf(VERAS_SESSION) });
  expect(status).toBe(503);
  expect(headers['set-cookie']).toBeUndefined();
});

test('a link tells whom it is for', async () => {
  const lookAtInvitation = vi.fn<PeopleOptions['lookAtInvitation']>().mockResolvedValue({ name: 'Анна', phone: '+79001234567' });
  expect(await send('POST', '/api/invitations/look', { lookAtInvitation }, { payload: { token: LINK } })).toMatchObject({ status: 200, body: { name: 'Анна', phone: '+79001234567' } });
  expect(lookAtInvitation).toHaveBeenCalledExactlyOnceWith(LINK);
});

test('a link that does not work says nothing else', async () => {
  const over = { lookAtInvitation: async () => undefined, acceptInvitation: async () => undefined };
  const gone = { status: 410, body: { error: 'invitation_over' } };
  expect(await send('POST', '/api/invitations/look', over, { payload: { token: 'any' } })).toMatchObject(gone);
  const accepted = await send('POST', '/api/invitations/accept', over, { payload: { token: 'any', password: 'long enough' } });
  expect(accepted).toMatchObject(gone);
  expect(accepted.headers['set-cookie']).toBeUndefined();
});

test('with a link and a password this browser is signed in', async () => {
  const acceptInvitation = vi.fn<PeopleOptions['acceptInvitation']>().mockResolvedValue({ user: VERA, token: NEW_SESSION });
  const { status, body, headers } = await send('POST', '/api/invitations/accept', { acceptInvitation }, { payload: { token: LINK, password: '  восемь' }, headers: cookieOf(BORIS_SESSION) });
  expect(status).toBe(200);
  expect(body).toMatchObject({ user: VERA });
  expect(headers['set-cookie']).toContain(`rms_session=${NEW_SESSION}; `);
  expect(acceptInvitation).toHaveBeenCalledExactlyOnceWith({ token: LINK, password: '  восемь', earlierSession: BORIS_SESSION });
});

test.each([['seven characters', '1234567'], ['201 characters', 'a'.repeat(201)]])('a password of %s is refused', async (_what, password) => {
  expect(await send('POST', '/api/invitations/accept', {}, { payload: { token: LINK, password } })).toMatchObject({ status: 400, body: { error: 'invalid_request' } });
});

test('a password that finds no room in the queue may come again', async () => {
  const acceptInvitation = () => Promise.reject(new TooBusyError());
  expect(await send('POST', '/api/invitations/accept', { acceptInvitation }, { payload: { token: LINK, password: 'long enough' } })).toMatchObject({ status: 429, body: { error: 'too_many_attempts' } });
});

test.each(['/api/session', '/api/invitations/look', '/api/invitations/accept'])('%s takes no large body: everybody could fill the memory with it', async (url) => {
  const filler = 'a'.repeat(8 * 1024);
  expect(await send('POST', url, {}, { payload: { phone: '+79001234567', token: LINK, password: 'long enough', filler } })).toMatchObject({ status: 413, body: { error: 'invalid_request' } });
});

test('the longest password fits, however it is written', async () => {
  const acceptInvitation = vi.fn<PeopleOptions['acceptInvitation']>().mockResolvedValue({ user: VERA, token: NEW_SESSION });
  app = await buildPeopleApp({ acceptInvitation });
  const escaped = '\\ud83c\\udf55'.repeat(200);
  const response = await app.inject({ method: 'POST', url: '/api/invitations/accept', headers: { 'content-type': 'application/json' }, payload: `{"token":"${LINK}","password":"${escaped}"}` });
  expect(response.statusCode).toBe(200);
});
