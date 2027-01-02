import { Access, sessionSetCookie, shownPhone, tokenOfReply } from '../../support/access.js';
import { query, readTables } from '../../support/database.js';
import { tokenHash } from '../../support/sessions.js';
import { expect, test } from '../../support/access-system.js';

/** No password and no token in the database, the journal, the answers or what the server prints. */
test.describe.configure({ mode: 'default', timeout: 90_000 });

const SECRET = 'Очень-тайный-пароль-4815162342';
const WRONG = 'Тоже-тайный-но-неверный-1623';

test('after a whole life of a sign-in neither a password nor a token nor a number is anywhere it must not be', async ({ stock }) => {
  const access = new Access(stock.system);
  const printedBefore = stock.system.output.length;
  const person = await access.addUser();
  // So that the lists that are searched below are given to this person (ticket 19).
  await access.makeOwner(person.id);
  const invitation = await access.invite(person.id);
  const answers = [await access.look(invitation.token)];
  const accepted = await access.accept(invitation.token, SECRET);
  const signedIn = await access.signIn(person.phone, SECRET);
  const [first, second] = [tokenOfReply(accepted), tokenOfReply(signedIn)];
  const tokens = [first, second];
  answers.push(accepted, signedIn, await access.signIn(person.phone, WRONG), await access.accept(invitation.token, SECRET));
  answers.push(await access.session(second), await access.call('GET', '/api/users', { token: second }), await access.call('GET', '/api/audit-log', { token: second }));
  await access.call('DELETE', '/api/session', { token: first });

  const hashes = tokens.concat(invitation.token).map((token) => tokenHash(token));
  const stored = query(access.container, `select password_hash from rms.user_passwords where user_id = '${person.id}'`);
  expect(stored).toMatch(/^scrypt\$32768\$8\$1\$[A-Za-z0-9_-]{22}\$[A-Za-z0-9_-]{86}$/);

  const said = answers.map(({ text }) => text).join('\n');
  for (const secret of [SECRET, WRONG, ...tokens, ...hashes, stored]) expect.soft(said.includes(secret), `an answer tells ${secret}`).toBe(false);
  const tables = JSON.stringify(readTables(access.container)) + JSON.stringify(query(access.container, 'select coalesce(jsonb_agg(to_jsonb(s)), \'[]\') from rms.user_sessions s'));
  for (const secret of [SECRET, WRONG, invitation.token, ...tokens]) expect.soft(tables.includes(secret), `the database keeps ${secret}`).toBe(false);
  expect(access.count('rms.user_sessions', `token_hash = '${tokenHash(second)}'`), 'by its hash').toBe(1);
  expect(access.count('rms.user_invitations', `token_hash = '${tokenHash(invitation.token)}'`)).toBe(1);
  const journal = JSON.stringify(await access.journal());
  for (const secret of [invitation.token, stored, ...hashes]) expect.soft(journal.includes(secret)).toBe(false);

  const printed = stock.system.output.slice(printedBefore);
  const national = person.phone.slice(2);
  for (const secret of [SECRET, WRONG, invitation.token, ...tokens, ...hashes, stored, national, shownPhone(person.phone)]) {
    expect.soft(printed.includes(secret), `the server prints ${secret}`).toBe(false);
  }
  expect(sessionSetCookie(signedIn)).toBeDefined();

  // The salt is a person’s own: one password is not one stored text.
  const other = await access.hire({}, SECRET);
  expect(query(access.container, `select password_hash from rms.user_passwords where user_id = '${other.id}'`)).not.toBe(stored);
});
