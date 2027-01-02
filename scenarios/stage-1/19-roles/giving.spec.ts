import { randomUUID } from 'node:crypto';

import { Access, newPhone, personName, userOf } from '../../support/access.js';
import { query, queryAs, readTables } from '../../support/database.js';
import { addWithRole, answerOf, apiFormOf, changeRole, EVERY_ROLE, forCities, forGroup, forVenues, grantOf, hireWithRole, levelInTable, roleEntries, roleFields, roleInList, SECTION_NAMES, sendRole, shownRole } from '../../support/roles.js';
import { expect, test } from '../../support/roles-system.js';
import { Founder } from '../../support/structure-system.js';

/** The owner gives, changes and takes a role: through `POST` and `PUT /api/users`. */
test.describe.configure({ mode: 'default', timeout: 120_000 });

test('the session and the list tell the role, its places by name and the 12 levels; without a role both say null', async ({ stock, world }) => {
  const access = new Access(stock.system);
  const owner = await access.owner();
  const { a1, b1 } = world;
  for (const role of EVERY_ROLE.filter((one) => one !== 'owner')) {
    const member = await hireWithRole(access, forVenues(role, b1.venue));
    const grant = await grantOf(access, member.token);
    const sections = Object.fromEntries(SECTION_NAMES.map((section) => [section, levelInTable(role, section)]));
    expect.soft(grant, role).toEqual({ role, scope: { wholeGroup: false, cities: [], venues: [b1.venue] }, sections });
    expect.soft(await roleInList(access, owner, member), role).toEqual(shownRole(role, { venues: [b1.venue] }));
  }
  const ofCity = await hireWithRole(access, forCities('manager', a1.city));
  expect(await grantOf(access, ofCity.token)).toMatchObject({ scope: { wholeGroup: false, cities: [a1.city], venues: [] } });
  const none = await hireWithRole(access, null);
  expect(await grantOf(access, none.token)).toBeNull();
  expect(await roleInList(access, owner, none)).toBeNull();
  const me = userOf(await access.session(owner));
  const ofOwner = Object.fromEntries(SECTION_NAMES.map((section) => [section, levelInTable('owner', section)]));
  expect(await grantOf(access, owner)).toEqual({ role: 'owner', scope: { wholeGroup: true, cities: [], venues: [] }, sections: ofOwner });
  expect(await roleInList(access, owner, { id: String(me['id']) })).toEqual(shownRole('owner', 'group'));
});

test('a repeat is done once, and a program of the version before, which says nothing of roles, takes none away', async ({ stock, world }) => {
  const access = new Access(stock.system);
  const owner = await access.owner();
  const id = randomUUID();
  const body = { id, name: personName(), position: 'повар', phone: newPhone() };
  const form = await apiFormOf(access);
  const post = (role: unknown) => access.call('POST', '/api/users', { token: owner, body: { ...body, ...roleFields(form, role) } });
  const role = forCities('chef', world.a1.city, world.b1.city);
  expect((await post(role)).status).toBe(201);
  // The order of the places does not matter, and a venue of a city that is named too says nothing new.
  const again = { ...role, cityIds: role.cityIds.toReversed(), venueIds: [world.a1.venue.id] };
  expect((await post(again)).status).toBe(200);
  expect(answerOf(await post(forCities('chef', world.a1.city)))).toMatchObject({ status: 409, body: { error: 'recorded_differently' } });
  const shown = () => roleInList(access, owner, { id });
  const cities = shownRole('chef', { cities: [world.a1.city, world.b1.city] });
  expect(await shown()).toMatchObject({ role: 'chef', venues: [] });
  expect((await shown() as { cities: unknown[] }).cities).toEqual(expect.arrayContaining([...cities.cities]));

  const seen = { name: body.name, position: body.position, phone: body.phone };
  const put = await access.call('PUT', `/api/users/${id}`, { token: owner, body: { ...seen, position: 'пекарь', seen } });
  expect(put.status, put.text).toBe(200);
  expect(await shown()).toMatchObject({ role: 'chef' });
  const old = await access.addUser();
  expect(await roleInList(access, owner, old)).toBeNull();
});

test('a role is corrected on what was seen, in any order of the ids', async ({ stock, world }) => {
  const access = new Access(stock.system);
  const owner = await access.owner();
  const first = forVenues('manager', world.a1.venue, world.b1.venue);
  const person = await addWithRole(access, first);
  const next = forGroup('accountant');
  const stale = await sendRole(access, person, next, forVenues('manager', world.a1.venue));
  expect(answerOf(stale)).toMatchObject({ status: 409, body: { error: 'changed_meanwhile' } });
  expect(answerOf(await sendRole(access, person, next, null))).toMatchObject({ status: 409, body: { error: 'changed_meanwhile' } });
  const known = { name: person.name, position: person.position, phone: person.phone };
  const unseen = await access.call('PUT', `/api/users/${person.id}`, { token: owner, body: { ...known, ...roleFields(await apiFormOf(access), next), seen: known } });
  expect(unseen.status, 'what was there has to be said').toBe(400);
  expect(await roleInList(access, owner, person)).toMatchObject({ role: 'manager' });

  await changeRole(access, person, next, { ...first, venueIds: first.venueIds.toReversed() });
  expect(await roleInList(access, owner, person)).toEqual(shownRole('accountant', 'group'));
  await changeRole(access, person, null, next);
  expect(await roleInList(access, owner, person)).toBeNull();
});

test('a role without a place, with both, of no such kind or in no such place is refused and nothing is written', async ({ stock, world }) => {
  const access = new Access(stock.system);
  const owner = await access.owner();
  const person = await access.addUser();
  const { a1 } = world;
  const content = () => JSON.stringify(Object.entries(readTables(access.container)).filter(([name]) => !name.endsWith('.till_exchange')));
  const before = content();
  const form = await apiFormOf(access);
  const wrong: readonly (readonly [string, object, number])[] = [
    ['the whole group and a city', { ...forCities('manager', a1.city), wholeGroup: true }, 400],
    ['the whole group and a venue', { ...forVenues('manager', a1.venue), wholeGroup: true }, 400],
    ['no place at all', forVenues('manager'), 400],
    ['an unknown role', { ...forGroup('manager'), role: 'director' }, 400],
    ['the owner', { ...forGroup('manager'), role: 'owner' }, 400],
    ['an unknown city', forCities('manager', { id: randomUUID() }), 404],
    ['an unknown venue', forVenues('manager', a1.venue, { id: randomUUID() }), 404],
    ['a venue given as a city', forCities('manager', a1.venue), 404],
  ];
  for (const [what, role, status] of wrong) {
    const added = await access.call('POST', '/api/users', { token: owner, body: { id: randomUUID(), name: personName(), position: 'повар', phone: newPhone(), ...roleFields(form, role) } });
    expect.soft(added.status, `${what}, a new person: ${added.text}`).toBe(status);
    const corrected = await sendRole(access, person, role as never, null);
    expect.soft(corrected.status, `${what}, a correction: ${corrected.text}`).toBe(status);
  }
  expect(content()).toBe(before);
});

test('an owner keeps their role, nobody becomes one here, and the server cannot make one', async ({ stock }) => {
  const access = new Access(stock.system);
  const owner = await access.owner();
  const vera = await hireWithRole(access, null);
  await access.makeOwner(vera.id);
  expect(answerOf(await sendRole(access, vera, forGroup('accountant'), null))).toMatchObject({ status: 409, body: { error: 'owner_keeps_role' } });
  expect(query(access.container, `select count(*) from rms.user_roles where user_id = '${vera.id}'`)).toBe('0');

  const id = randomUUID();
  const reply = await access.call('POST', '/api/users', { token: owner, body: { id, name: personName(), position: 'владелец', phone: newPhone(), isOwner: true } });
  expect([201, 400]).toContain(reply.status);
  expect(access.count('rms.user_access', `user_id = '${id}' and is_owner`)).toBe(0);
  const person = await addWithRole(access, forGroup('manager'));
  expect(() => queryAs('rms_app', access.container, `update rms.user_access set is_owner = true where user_id = '${person.id}'`)).toThrow(/42501|permission denied/);
  expect(() => query(access.container, `update rms.user_roles set role = 'owner' where user_id = '${person.id}'`)).toThrow(/check constraint/);
});

test('the command that makes an owner removes the role', async ({ stock, world }) => {
  const access = new Access(stock.system);
  const person = await hireWithRole(access, forCities('manager', world.a1.city));
  expect(access.count('rms.user_roles', `user_id = '${person.id}'`)).toBe(1);
  const { exitCode, output } = await stock.system.runCommand('owner:invite', person.name, person.phone);
  expect(exitCode, output).toBe(0);
  expect(access.count('rms.user_roles', `user_id = '${person.id}'`)).toBe(0);
  expect(await grantOf(access, person.token)).toMatchObject({ role: 'owner', scope: { wholeGroup: true } });
});

test('the journal tells who has given whom which role, with the names of the places as they were then', async ({ stock }) => {
  const access = new Access(stock.system);
  const owner = await access.owner();
  const founder = new Founder(stock);
  const city = await founder.city();
  const venue = await founder.venue({ cityId: city.id });
  const ofVenue = forVenues('manager', venue);
  const person = await addWithRole(access, ofVenue);
  // The same role with other places: one entry both before and after ticket 20, which writes one for each role.
  const ofCity = forCities('manager', city);
  await changeRole(access, person, ofCity, ofVenue);
  // Nothing new, and something that does not work: no entry of either kind.
  await changeRole(access, person, ofCity, ofCity);
  const other = await access.addUser();
  const known = { name: person.name, position: person.position, phone: person.phone };
  const form = await apiFormOf(access);
  const taken = await access.call('PUT', `/api/users/${person.id}`, { token: owner, body: { ...known, phone: other.phone, ...roleFields(form, null), seen: { ...known, ...roleFields(form, ofCity) } } });
  expect(taken.status).toBe(409);
  const renamed = await founder.api.put('city', city.id, { name: `${city.name} Новая`, seen: { name: city.name } }, await founder.user());
  expect(renamed.status, JSON.stringify(renamed.body)).toBe(200);
  await changeRole(access, person, null, ofCity);

  const manager = { role: 'manager', wholeGroup: false, cityNames: [], venueNames: [venue.name] };
  const wider = { role: 'manager', wholeGroup: false, cityNames: [city.name], venueNames: [] };
  const entries = await roleEntries(access, person.name);
  expect(entries.map(({ userId, name, earlier, now }) => ({ userId, name, earlier, now }))).toEqual([
    { userId: person.id, name: person.name, earlier: { ...wider, cityNames: [`${city.name} Новая`] }, now: null },
    { userId: person.id, name: person.name, earlier: manager, now: wider },
    { userId: person.id, name: person.name, earlier: null, now: manager },
  ]);
  const all = await access.journalAbout(person.name);
  expect(all.filter(({ action }) => action === 'user_added')).toHaveLength(1);
  expect(all.filter(({ action }) => action === 'user_changed')).toEqual([]);
});
