import { Access } from '../../support/access.js';
import { addWithRole, answerOf, changeRole, forCities, forGroup, forVenues, hireWithRole, objectsIn, OWNER_ONLY, personInList, roleEntries, shownRole } from '../../support/roles.js';
import { expect, test } from '../../support/roles-system.js';

/** Whom somebody who is no owner sees in «Сотрудники». */
test.describe.configure({ mode: 'default', timeout: 120_000 });

test('a manager sees those whose role works in the own venue, and no number of anybody else', async ({ stock, world }) => {
  const access = new Access(stock.system);
  const owner = await access.owner();
  const { a1, a2, b1, manager, buyer, stranger } = world;
  const whole = await addWithRole(access, forGroup('accountant'));
  const none = await addWithRole(access, null);
  const neighbour = await addWithRole(access, forVenues('manager', a2.venue));
  const both = await addWithRole(access, forVenues('manager', a1.venue, b1.venue));

  const reply = await access.call('GET', '/api/users', { token: manager.token });
  const seen = objectsIn(reply.body, 'users').map(({ id }) => id);
  const ownerId = (await access.users(owner)).find(({ isOwner }) => isOwner)?.['id'];
  expect(seen).toEqual(expect.arrayContaining([manager.id, buyer.id, whole.id, both.id, ownerId]));
  for (const person of [stranger, none, neighbour]) {
    expect.soft(seen, person.name).not.toContain(person.id);
    expect.soft(reply.text.includes(person.phone) || reply.text.includes(person.name), person.name).toBe(false);
  }
  // Of the places of another one only those in the own scope.
  expect((await personInList(access, manager.token, both))?.['role']).toEqual(shownRole('manager', { venues: [a1.venue] }));
  expect((await personInList(access, owner, both))?.['role']).toMatchObject({ role: 'manager', venues: expect.arrayContaining([a1.venue, b1.venue]) });
  expect(reply.text).not.toContain(b1.venue.name);

  const assistant = await hireWithRole(access, forVenues('assistant_manager', a1.venue));
  const same = (await access.users(assistant.token)).map(({ id }) => id);
  expect(new Set(same)).toEqual(new Set([...seen, assistant.id]));
  expect(same).toHaveLength(seen.length + 1);
  const add = await access.call('POST', '/api/users', { token: manager.token, body: { id: crypto.randomUUID(), name: 'Новый', position: 'повар', phone: '+79990000000' } });
  expect(answerOf(add)).toEqual(OWNER_ONLY);

  // The journal about people follows the same list, and names no place outside of the scope.
  const journal = await access.call('GET', '/api/audit-log', { token: manager.token });
  for (const person of [none, neighbour]) expect.soft(journal.text, person.name).not.toContain(person.name);
  expect(journal.text).toContain(whole.name);
  expect(await roleEntries(access, neighbour.name)).toHaveLength(1);

  // A change of foreign places alone is no change for the manager: before and after look alike.
  const first = forVenues('manager', a1.venue, b1.venue);
  await changeRole(access, both, forVenues('manager', a1.venue, a2.venue), first);
  expect(await roleEntries(access, both.name), 'the owner reads the change').toHaveLength(2);
  const later = objectsIn((await access.call('GET', '/api/audit-log', { token: manager.token })).body, 'entries');
  expect(later.filter((entry) => entry['action'] === 'role_changed' && JSON.stringify(entry).includes(both.name))).toHaveLength(1);
});

test('a role of a city makes somebody seen by everybody who works in one of its venues, and by nobody beside them', async ({ stock, world }) => {
  const access = new Access(stock.system);
  const ofCity = await addWithRole(access, forCities('purchasing_manager', world.b1.city));
  expect(await personInList(access, world.stranger.token, ofCity)).toBeDefined();
  expect(await personInList(access, world.manager.token, ofCity)).toBeUndefined();
  const none = await hireWithRole(access, null);
  expect(answerOf(await access.call('GET', '/api/users', { token: none.token }))).toEqual({ status: 403, body: { error: 'not_allowed' } });
});
