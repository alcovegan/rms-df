import { Access, PASSWORD, shownPhone, tokenOfReply, userOf } from '../../support/access.js';
import { databaseClock } from '../../support/database.js';
import { newToken, tokenHash } from '../../support/sessions.js';
import { expect, test } from '../../support/access-system.js';

/** The link: 3 days, once, the newest only. A new password ends what was signed in before. */
test.describe.configure({ mode: 'default', timeout: 90_000 });

const OVER = { status: 410, body: { error: 'invitation_over' } };
const DAY_MS = 86_400_000;
const answerOf = ({ status, body }: { status: number; body: unknown }) => ({ status, body });

test('a link names its person, works once, and chooses the password: who accepts is signed in', async ({ stock }) => {
  const access = new Access(stock.system);
  const person = await access.addUser();
  const { token, expiresAt } = await access.invite(person.id);
  expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
  expect(Math.abs(Date.parse(expiresAt) - databaseClock(access.container) - 3 * DAY_MS)).toBeLessThan(60_000);
  const looked = await access.look(token);
  expect(looked.status).toBe(200);
  expect(looked.body).toMatchObject({ name: person.name });
  expect([person.phone, shownPhone(person.phone)]).toContain((looked.body as { phone: string }).phone);

  const accepted = await access.accept(token, PASSWORD);
  expect(accepted.status, accepted.text).toBe(200);
  expect(userOf(accepted)['id']).toBe(person.id);
  expect((await access.session(tokenOfReply(accepted))).status).toBe(200);
  expect((await access.signIn(person.phone, PASSWORD)).status).toBe(200);

  expect(answerOf(await access.look(token))).toEqual(OVER);
  expect(answerOf(await access.accept(token, 'другой пароль 99'))).toEqual(OVER);
  expect((await access.signIn(person.phone, 'другой пароль 99')).status).toBe(401);
});

test('unknown, cancelled by a newer one, and older than 3 days are all answered alike', async ({ stock }) => {
  const access = new Access(stock.system);
  const person = await access.addUser();
  const first = await access.invite(person.id);
  const second = await access.invite(person.id);
  for (const token of [first.token, newToken(), 'кривая ссылка', tokenHash(second.token)]) {
    expect.soft(answerOf(await access.look(token)), token).toEqual(OVER);
    expect.soft(answerOf(await access.accept(token, PASSWORD)), token).toEqual(OVER);
  }
  access.age('rms.user_invitations', person.id, '2 days 23 hours');
  expect((await access.look(second.token)).status, 'still within the 3 days').toBe(200);
  access.age('rms.user_invitations', person.id, '2 hours');
  expect(answerOf(await access.look(second.token))).toEqual(OVER);
  expect(answerOf(await access.accept(second.token, PASSWORD))).toEqual(OVER);
  expect(access.count('rms.user_passwords', `user_id = '${person.id}'`)).toBe(0);
});

test('two who accept one link at once: one wins, and only that password works', async ({ stock }) => {
  const access = new Access(stock.system);
  const person = await access.addUser();
  const { token } = await access.invite(person.id);
  const passwords = ['первый пароль', 'второй пароль', 'третий пароль', 'четвёртый пароль'];
  const replies = await Promise.all(passwords.map((password) => access.accept(token, password)));
  expect(replies.map(({ status }) => status).toSorted((one, other) => one - other)).toEqual([200, 410, 410, 410]);
  expect(access.sessionsOf(person)).toBe(1);
  for (const [index, password] of passwords.entries()) {
    expect.soft((await access.signIn(person.phone, password)).status, password).toBe(replies[index]?.status === 200 ? 200 : 401);
  }
});

test('a password has 8 to 200 characters, nothing is trimmed, and a refused one leaves the link unused', async ({ stock }) => {
  const access = new Access(stock.system);
  const person = await access.addUser();
  const { token } = await access.invite(person.id);
  for (const wrong of ['', '1234567', 'я'.repeat(201)]) {
    expect.soft(answerOf(await access.accept(token, wrong)), `${wrong.length}`).toEqual({ status: 400, body: { error: 'invalid_request' } });
  }
  expect((await access.accept(token, '  1234  ')).status, 'eight with the spaces').toBe(200);
  expect((await access.signIn(person.phone, '1234')).status).toBe(401);
  expect((await access.signIn(person.phone, '  1234  ')).status).toBe(200);
  for (const password of ['ю'.repeat(200), '12345678']) {
    expect((await access.accept((await access.invite(person.id)).token, password)).status, `${password.length}`).toBe(200);
    expect((await access.signIn(person.phone, password)).status).toBe(200);
  }
});

test('the old password and the old sessions work until the new one is set, and then all of them end and the failures are forgotten', async ({ stock }) => {
  const access = new Access(stock.system);
  const [person, other] = [await access.hire(), await access.hire()];
  const oldPhone = tokenOfReply(await access.signIn(person.phone, person.password));
  const { token } = await access.invite(person.id);
  expect((await access.session(oldPhone)).status, 'a link alone ends nothing').toBe(200);
  expect((await access.signIn(person.phone, person.password)).status).toBe(200);
  for (let attempt = 0; attempt < 5; attempt += 1) await access.signIn(person.phone, 'забыла совсем');

  const accepted = await access.accept(token, 'новый пароль 2027');
  expect(accepted.status, accepted.text).toBe(200);

  for (const old of [person.token, oldPhone]) expect((await access.session(old)).status).toBe(401);
  expect(access.sessionsOf(person)).toBe(1);
  expect((await access.signIn(person.phone, 'новый пароль 2027')).status, 'no waiting either').toBe(200);
  expect((await access.signIn(person.phone, person.password)).status).toBe(401);
  expect((await access.session(other.token)).status, 'somebody else is not touched').toBe(200);
});
