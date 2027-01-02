import { Access, newPhone, personName } from '../../support/access.js';
import { expect, test } from '../../support/access-system.js';
import { query } from '../../support/database.js';

/** Who is there, who may change it, and what the journal tells about it. */
test.describe.configure({ mode: 'default', timeout: 90_000 });

const answerOf = ({ status, body }: { status: number; body: unknown }) => ({ status, body });

test('the list shows everybody by name with position, number, ownership and whether they can sign in', async ({ stock }) => {
  const access = new Access(stock.system);
  const none = await access.addUser({ position: 'повар' });
  const invited = await access.addUser();
  await access.invite(invited.id);
  const active = await access.hireOwner();
  await access.invite(active.id);
  const over = await access.addUser();
  await access.invite(over.id);
  access.age('rms.user_invitations', over.id, '4 days');

  const users = await access.users(active.token);
  const of = (id: string) => users.find((user) => user['id'] === id);
  // Ticket 19 adds `role`, which is null for a person without one; ticket 20 says `roles`, a list that is empty then.
  const { role, roles, ...listed } = of(none.id) ?? {};
  expect(role ?? null).toBeNull();
  expect(roles ?? []).toEqual([]);
  expect(listed).toEqual({ ...none, isOwner: false, access: 'none' });
  expect(of(invited.id)).toMatchObject({ access: 'invited' });
  expect(of(active.id)).toMatchObject({ access: 'active' });
  expect(of(over.id), 'a link that does not work is no invitation').toMatchObject({ access: 'none' });
  expect(users.find((user) => user['name'] === 'Ольга Соколова')).toMatchObject({ isOwner: true, position: 'владелец' });
  const names = users.map((user) => String(user['name'])).filter((name) => name.startsWith('Марфа '));
  expect(names).toEqual(names.toSorted((one, other) => one.localeCompare(other, 'ru')));
});

test('only an owner adds, corrects and invites: anybody else gets `owner_only`, also for themselves and for the owner', async ({ stock }) => {
  const access = new Access(stock.system);
  const manager = await access.hire();
  const olga = await stock.user('Ольга Соколова');
  const before = await access.users();
  const links = access.count('rms.user_invitations');
  const attempts = [
    ['POST', '/api/users', { id: crypto.randomUUID(), name: personName(), position: 'владелец', phone: newPhone() }],
    ['PUT', `/api/users/${manager.id}`, { name: manager.name, position: 'владелец', phone: manager.phone, seen: { name: manager.name, position: manager.position, phone: manager.phone } }],
    ['POST', `/api/users/${olga.id}/invitations`, {}],
    ['POST', `/api/users/${manager.id}/invitations`, {}],
  ] as const;
  for (const [method, path, body] of attempts) {
    expect.soft(answerOf(await access.call(method, path, { token: manager.token, body })), `${method} ${path}`).toEqual({ status: 403, body: { error: 'owner_only' } });
  }
  expect(await access.users()).toEqual(before);
  expect(access.count('rms.user_invitations')).toBe(links);

  // The owner, and somebody who was there before this ticket and has no number.
  const id = crypto.randomUUID();
  query(access.container, `insert into rms.users (id, name, position) values ('${id}', 'Без Номера ${id.slice(0, 8)}', 'повар')`);
  const reply = await access.call('POST', `/api/users/${id}/invitations`, { token: await access.owner(), body: {} });
  expect(answerOf(reply)).toEqual({ status: 409, body: { error: 'phone_missing' } });
  expect(access.count('rms.user_invitations', `user_id = '${id}'`)).toBe(0);
});

test('adding is done once: the same again is 200, something else under the same id or number is refused', async ({ stock }) => {
  const access = new Access(stock.system);
  const token = await access.owner();
  const id = crypto.randomUUID();
  const body = { id, name: personName(), position: 'повар', phone: newPhone() };
  const post = (changes: object = {}) => access.call('POST', '/api/users', { token, body: { ...body, ...changes } });
  expect(answerOf(await post())).toEqual({ status: 201, body: { id } });
  expect((await post({ name: `  ${body.name}  `, phone: `8${body.phone.slice(2)}` })).status).toBe(200);
  expect(answerOf(await post({ position: 'пекарь' }))).toMatchObject({ status: 409, body: { error: 'recorded_differently' } });
  expect(answerOf(await post({ id: crypto.randomUUID() }))).toMatchObject({ status: 409, body: { error: 'phone_taken' } });
  for (const wrong of [{ name: '   ' }, { name: 'я'.repeat(101) }, { position: '' }, { position: 'я'.repeat(101) }]) {
    expect.soft((await post({ id: crypto.randomUUID(), phone: newPhone(), ...wrong })).status, JSON.stringify(wrong).slice(0, 40)).toBe(400);
  }
  const claimedName = personName('Самозванец');
  const claimed = await post({ id: crypto.randomUUID(), name: claimedName, phone: newPhone(), isOwner: true });
  expect([201, 400], 'nobody is made an owner this way').toContain(claimed.status);
  expect((await access.users()).filter((user) => user['name'] === claimedName && user['isOwner'] === true)).toEqual([]);
});

test('a correction is made on what was seen, and neither takes a number of somebody else nor signs anybody out', async ({ stock }) => {
  const access = new Access(stock.system);
  const token = await access.owner();
  const [person, other] = [await access.hire(), await access.addUser()];
  const seen = { name: person.name, position: person.position, phone: person.phone };
  const put = (id: string, body: object) => access.call('PUT', `/api/users/${id}`, { token, body });
  const next = { name: personName('Новая'), position: 'пекарь', phone: newPhone() };
  expect(answerOf(await put(person.id, { ...next, phone: other.phone, seen }))).toMatchObject({ status: 409, body: { error: 'phone_taken' } });
  expect((await put(person.id, { ...next, seen })).status).toBe(200);
  expect(answerOf(await put(person.id, { ...seen, name: 'Опоздавшая', seen }))).toMatchObject({ status: 409, body: { error: 'changed_meanwhile' } });
  expect((await put(crypto.randomUUID(), { ...next, phone: newPhone(), seen })).status).toBe(404);
  expect((await access.session(person.token)).status).toBe(200);
  expect((await access.signIn(next.phone, person.password)).status, 'the new number signs in').toBe(200);
  expect((await access.signIn(person.phone, person.password)).status).toBe(401);

  const [changed, ...earlier] = (await access.journalAbout(next.name)).filter(({ action }) => action === 'user_changed');
  expect(earlier).toEqual([]);
  expect(changed?.['userName']).toBe('Ольга Соколова');
  const changes = JSON.stringify(changed);
  for (const value of [person.name, next.name, person.position, next.position]) expect(changes).toContain(JSON.stringify(value));
  for (const field of ['name', 'position', 'phone']) expect(changes).toContain(`"field":"${field}"`);
});

test('the journal tells who has added and invited whom, and when a password was set, each once', async ({ stock }) => {
  const access = new Access(stock.system);
  const person = await access.hire();
  await access.signIn(person.phone, person.password);
  await access.call('DELETE', '/api/session', { token: person.token });
  const entries = await access.journalAbout(person.name);
  expect(entries.map(({ action, userName }) => [action, userName])).toEqual([
    ['password_set', person.name],
    ['invitation_given', 'Ольга Соколова'],
    ['user_added', 'Ольга Соколова'],
  ]);
});
