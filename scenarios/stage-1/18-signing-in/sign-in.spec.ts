import { Access, newPhone, PASSWORD, sessionSetCookie, shownPhone, tokenOfReply, userOf } from '../../support/access.js';
import { tokenHash } from '../../support/sessions.js';
import { expect, test } from '../../support/access-system.js';

/** The number, the password, the cookie, the 30 days and the way out. Every scenario has people of its own. */
test.describe.configure({ mode: 'default', timeout: 90_000 });

const REFUSED = { status: 401, body: { error: 'wrong_phone_or_password' } };
const DAY_SECONDS = 86_400;

test('one number however it is written: spaces, brackets, hyphens, dots, 8, 7 or ten digits', async ({ stock }) => {
  const access = new Access(stock.system);
  const person = await access.hire();
  const national = person.phone.slice(2);
  const [a, b, c, d] = [national.slice(0, 3), national.slice(3, 6), national.slice(6, 8), national.slice(8)];
  const spellings = [person.phone, shownPhone(person.phone), `8 (${a}) ${b}${c}${d}`, `7${national}`, national, `8-${a}-${b}-${c}-${d}`, `+7.${a}.${b}.${c}.${d}`, ` 8 ${a} ${b} ${c} ${d} `];
  for (const phone of spellings) {
    const reply = await access.signIn(phone, person.password);
    expect.soft(reply.status, phone).toBe(200);
    expect.soft(userOf(reply)['id'], phone).toBe(person.id);
  }
});

test('a number is kept in one form, a foreign one needs its «+», and a number of somebody else is taken in any spelling', async ({ stock }) => {
  const access = new Access(stock.system);
  const token = await access.owner();
  const phone = newPhone();
  const person = await access.addUser({ phone: `8 (${phone.slice(2, 5)}) ${phone.slice(5)}` });
  expect((await access.users()).find(({ id }) => id === person.id)?.['phone']).toBe(phone);
  const post = (changes: object) => access.call('POST', '/api/users', { token, body: { id: crypto.randomUUID(), name: 'Кто-то', position: 'повар', ...changes } });
  expect((await post({ phone: shownPhone(phone) })).body).toMatchObject({ error: 'phone_taken' });
  const abroad = `+3${phone.slice(3)}`;
  const foreign = await access.addUser({ phone: `${abroad.slice(0, 3)} ${abroad.slice(3)}` });
  expect((await access.users()).find(({ id }) => id === foreign.id)?.['phone']).toBe(abroad);
  for (const wrong of [abroad.slice(1), '+1234567', `+${'1'.repeat(16)}`, '12345', 'нет номера', `+7900123456a`, '']) {
    const reply = await post({ phone: wrong });
    expect.soft([reply.status, reply.body], wrong).toEqual([400, { error: 'invalid_request' }]);
  }
});

test('a wrong password, an unknown number, a person without a password and an unreadable number are answered alike', async ({ stock }) => {
  const access = new Access(stock.system);
  const person = await access.hire();
  const uninvited = await access.addUser();
  const invited = await access.addUser();
  await access.invite(invited.id);
  const attempts = { 'wrong password': [person.phone, `${PASSWORD}!`], 'spaces are part of it': [person.phone, ` ${PASSWORD} `], 'unknown number': [newPhone(), PASSWORD], 'no password yet': [uninvited.phone, PASSWORD], 'only invited': [invited.phone, PASSWORD], 'unreadable number': ['12345', PASSWORD] };
  for (const [what, [phone = '', password = '']] of Object.entries(attempts)) {
    const reply = await access.signIn(phone, password);
    expect.soft({ status: reply.status, body: reply.body }, what).toEqual(REFUSED);
    expect.soft(sessionSetCookie(reply), what).toBeUndefined();
  }
});

test('an unknown number takes about as long as a wrong password', async ({ stock }) => {
  const access = new Access(stock.system);
  const people = [await access.hire(), await access.hire(), await access.hire()];
  const time = async (phone: string): Promise<number> => {
    const startedAt = performance.now();
    expect((await access.signIn(phone, 'не тот пароль')).status).toBe(401);
    return performance.now() - startedAt;
  };
  const [known, unknown]: [number[], number[]] = [[], []];
  for (const { phone } of [...people, ...people, ...people]) {
    known.push(await time(phone));
    unknown.push(await time(newPhone()));
  }
  const median = (all: number[]) => all.toSorted((one, other) => one - other)[Math.floor(all.length / 2)] ?? 0;
  // Without hashing an answer for nobody comes tens of times sooner.
  expect(median(unknown)).toBeGreaterThan(median(known) / 2);
});

test('the cookie is for the server alone and for 30 days, and over http it is not `Secure`', async ({ stock }) => {
  const access = new Access(stock.system);
  const person = await access.hire();
  const reply = await access.signIn(person.phone, person.password);
  const cookie = sessionSetCookie(reply) ?? '';
  expect(cookie).toMatch(/; *HttpOnly/i);
  expect(cookie).toMatch(/; *SameSite=Lax/i);
  expect(cookie).toMatch(/; *Path=\/(;|$)/i);
  expect(cookie, 'this installation is not on https').not.toMatch(/; *Secure/i);
  expect(cookie).not.toMatch(/; *Domain=/i);
  const maxAge = /; *Max-Age=(\d+)/i.exec(cookie)?.[1];
  const expires = /; *Expires=([^;]+)/i.exec(cookie)?.[1];
  const seconds = maxAge === undefined ? (Date.parse(expires ?? '') - Date.now()) / 1000 : Number(maxAge);
  expect(Math.abs(seconds - 30 * DAY_SECONDS)).toBeLessThan(DAY_SECONDS / 24);
  expect(tokenOfReply(reply), '32 random bytes in base64url').toMatch(/^[A-Za-z0-9_-]{43}$/);
  expect(reply.headers.get('cache-control')).toContain('no-store');
  // Ticket 19 adds `access`, which is null for a person without a role.
  const { access: grant, ...user } = userOf(await access.session(tokenOfReply(reply)));
  expect(grant ?? null).toBeNull();
  expect(user).toEqual({ id: person.id, name: person.name, position: person.position, phone: person.phone, isOwner: false });
});

test('a new sign-in in a browser replaces its session, and the other devices stay signed in', async ({ stock }) => {
  const access = new Access(stock.system);
  const person = await access.hire();
  const otherDevice = tokenOfReply(await access.signIn(person.phone, person.password));
  const again = tokenOfReply(await access.signIn(person.phone, person.password, person.token));
  expect(again).not.toBe(person.token);
  expect((await access.session(person.token)).status).toBe(401);
  expect((await access.session(again)).status).toBe(200);
  expect((await access.session(otherDevice)).status).toBe(200);
  expect(access.sessionsOf(person)).toBe(2);
});

test('signing out ends this session in the database at once, and may be repeated', async ({ stock }) => {
  const access = new Access(stock.system);
  const person = await access.hire();
  const otherDevice = tokenOfReply(await access.signIn(person.phone, person.password));
  const out = await access.call('DELETE', '/api/session', { token: person.token });
  expect(out.status).toBe(204);
  expect(sessionSetCookie(out), 'the browser is told to forget it').toMatch(/Max-Age=0|Expires=Thu, 01 Jan 1970/i);
  expect(access.count('rms.user_sessions', `token_hash = '${tokenHash(person.token)}'`)).toBe(0);
  expect((await access.session(person.token)).status).toBe(401);
  expect((await access.call('DELETE', '/api/session', { token: person.token })).status).toBe(204);
  expect((await access.session(otherDevice)).status).toBe(200);
});

test('a session works for 30 days from signing in by the clock of the database, however much it is used', async ({ stock }) => {
  const access = new Access(stock.system);
  const person = await access.hireOwner();
  expect(access.count('rms.user_sessions', `user_id = '${person.id}' and expires_at - created_at between interval '30 days' - interval '1 minute' and interval '30 days' + interval '1 minute' and abs(extract(epoch from (now() - created_at))) < 120`)).toBe(1);
  access.age('rms.user_sessions', person.id, '29 days 23 hours');
  expect((await access.session(person.token)).status).toBe(200);
  expect((await access.call('GET', '/api/users', { token: person.token })).status).toBe(200);
  access.age('rms.user_sessions', person.id, '2 hours');
  expect((await access.session(person.token)).status).toBe(401);
  expect((await access.call('GET', '/api/users', { token: person.token })).body).toEqual({ error: 'user_unknown' });
});
