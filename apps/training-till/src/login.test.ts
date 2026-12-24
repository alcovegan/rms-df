import { randomUUID } from 'node:crypto';

import { afterEach, beforeEach, expect, test } from 'vitest';

import { LOGIN, PASSWORD, sha1, type Visitor, visitTill } from './test-support/visitor.ts';

const SHIFTS = '/resto/api/v2/cashshifts/list?openDateFrom=2026-12-01&openDateTo=2026-12-02&status=ANY';
const TOKEN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

let visitor: Visitor;

beforeEach(async () => {
  visitor = await visitTill();
});
afterEach(() => visitor.leave());

test('the token comes as bare text and as a cookie, and it opens the data', async () => {
  const { status, type, text, cookies } = await visitor.logIn();

  expect([status, type]).toEqual([200, 'text/plain;charset=utf-8']);
  expect(text).toMatch(TOKEN);
  expect(cookies).toEqual([expect.stringContaining(`key=${text}`)]);
  expect((await visitor.ask('GET', SHIFTS, { token: text })).status).toBe(200);
});

test.each([
  ['a wrong login', { login: 'nobody' }, 401, 'Неверный логин или пароль'],
  ['a wrong password', { pass: sha1('wrong') }, 401, 'Неверный логин или пароль'],
  ['the password itself instead of its hash', { pass: PASSWORD }, 401, 'Неверный логин или пароль'],
  ['no login', { login: '' }, 401, 'Не указан логин'],
  ['no hash', { pass: '' }, 401, 'Не указан hash пароля'],
  ['the hash of an empty password', { pass: sha1('') }, 401, 'Не указан пароль'],
  ['a request id that is not a UUID', { licenseRequestId: 'abc' }, 400, 'Invalid UUID string: abc'],
])('%s is refused with plain text and takes no place', async (_what, form, status, text) => {
  const answer = await visitor.logIn(form);

  expect(answer).toEqual({ status, type: 'text/plain;charset=utf-8', cookies: [], text });
  expect((await visitor.logIn()).status).toBe(200);
});

test.each(['GET', 'POST'])('%s with the password in the address is refused', async (method) => {
  const query = new URLSearchParams({ login: LOGIN, pass: sha1(PASSWORD) }).toString();

  const answer = await visitor.ask(method, `/resto/api/auth?${query}`);

  expect(answer).toMatchObject({ status: 400, type: 'text/plain;charset=utf-8', cookies: [] });
});

test('when all places are taken a login is refused with 403, a logout frees a place', async () => {
  const token = await visitor.takePlace();

  const refused = await visitor.logIn();
  expect(refused.status).toBe(403);
  expect(refused.text).toMatch(/^License enhancement is required: no connections available for module \S+$/);

  const bye = await visitor.ask('POST', '/resto/api/logout', { token });
  expect(bye).toMatchObject({ status: 200, cookies: ['key=; Max-Age=0'] });
  expect(bye.text).toMatch(/^Connection released: \S+$/);
  expect((await visitor.logIn()).status).toBe(200);
});

test('the token may also be handed back in a form, or with GET', async () => {
  const first = await visitor.takePlace();
  expect((await visitor.ask('POST', '/resto/api/logout', { form: { key: first } })).status).toBe(200);

  const second = await visitor.takePlace();
  expect((await visitor.ask('GET', '/resto/api/logout', { token: second })).status).toBe(200);
});

test('a repeated request id gets the same token, and after a logout a new one', async () => {
  const licenseRequestId = randomUUID();
  const first = await visitor.logIn({ licenseRequestId });

  expect((await visitor.logIn({ licenseRequestId })).text).toBe(first.text);

  await visitor.ask('POST', '/resto/api/logout', { token: first.text });
  const next = await visitor.logIn({ licenseRequestId });
  expect(next.status).toBe(200);
  expect(next.text).not.toBe(first.text);
});

test('a token expires although it is used, and frees its place', async () => {
  await visitor.configure({ tokenLifetimeSeconds: 0.05 });
  const token = await visitor.takePlace();
  expect((await visitor.ask('GET', SHIFTS, { token })).status).toBe(200);

  await expect.poll(async () => (await visitor.ask('GET', SHIFTS, { token })).status).toBe(401);

  expect((await visitor.logIn()).status).toBe(200);
});

test.each([
  ['no token', {}],
  ['an unknown token', { token: randomUUID() }],
])('%s: no data and no logout', async (_what, question) => {
  const refusal = { status: 401, type: 'text/plain;charset=utf-8', text: 'Token is expired or invalid' };

  expect(await visitor.ask('GET', SHIFTS, question)).toMatchObject(refusal);
  expect(await visitor.ask('POST', '/resto/api/logout', question)).toMatchObject(refusal);
});

test('a token of another form is told apart at the logout', async () => {
  const answer = await visitor.ask('POST', '/resto/api/logout', { token: 'abc' });

  expect(answer).toMatchObject({ status: 400, type: 'text/plain;charset=utf-8', text: 'Токен в неверном формате' });
});

test('a token in the address is no token', async () => {
  const token = await visitor.takePlace();

  expect((await visitor.ask('GET', `${SHIFTS}&key=${token}`)).status).toBe(401);
});
