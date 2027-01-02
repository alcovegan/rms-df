import { randomUUID } from 'node:crypto';

import { Access, newPhone, personName } from '../../support/access.js';
import { readTables } from '../../support/database.js';
import { answerOf, forCities, forGroup, forVenues, NOT_ALLOWED, roleEntries, shownRole } from '../../support/roles.js';
import { accessOfRoles, addWithRoles, changeRoles, hireWithRoles, knownOf, levelsAt, rolesInList, sendRoles } from '../../support/several-roles.js';
import { expect, test } from '../../support/several-roles-system.js';

/** The owner adds roles, takes them and changes their places: through `POST` and `PUT /api/users`. */
test.describe.configure({ mode: 'default', timeout: 120_000 });

const contentOf = (access: Access) => JSON.stringify(Object.entries(readTables(access.container)).filter(([name]) => !name.endsWith('.till_exchange')));

const toldOf = async (access: Access, name: string) => (await roleEntries(access, name)).map(({ earlier, now }) => ({ earlier, now }));

const inJournal = (role: string, venueNames: readonly string[], cityNames: readonly string[] = []) => ({ role, wholeGroup: false, cityNames, venueNames });

test('each role that is added, taken or moved has its own entry in the journal, all of one correction together', async ({ stock, sites }) => {
  const access = new Access(stock.system);
  const owner = await access.owner();
  const { x, y, z } = sites;
  const manager = forVenues('manager', x.venue);
  const buyer = forCities('buyer', x.city);
  const person = await addWithRoles(access, [buyer, manager]);
  // In the order of the table of the spec.
  expect(await rolesInList(access, owner, person)).toEqual([shownRole('buyer', { cities: [x.city] }), shownRole('manager', { venues: [x.venue] })]);
  const given = [{ earlier: null, now: inJournal('buyer', [], [x.city.name]) }, { earlier: null, now: inJournal('manager', [x.venue.name]) }];
  expect(await toldOf(access, person.name)).toEqual(expect.arrayContaining(given));
  expect(await toldOf(access, person.name)).toHaveLength(2);

  // One taken, one moved and one added at once.
  const moved = forVenues('manager', y.venue);
  const chef = forVenues('chef', z.venue);
  await changeRoles(access, person, [moved, chef], [manager, buyer]);
  const after = await toldOf(access, person.name);
  expect(after).toHaveLength(5);
  expect(after.slice(0, 3)).toEqual(
    expect.arrayContaining([
      { earlier: inJournal('buyer', [], [x.city.name]), now: null },
      { earlier: inJournal('manager', [x.venue.name]), now: inJournal('manager', [y.venue.name]) },
      { earlier: null, now: inJournal('chef', [z.venue.name]) },
    ]),
  );
  await changeRoles(access, person, [chef, moved], [chef, moved]);
  expect(await toldOf(access, person.name), 'nothing new, no entry').toHaveLength(5);
  await changeRoles(access, person, [], [chef, moved]);
  expect(await rolesInList(access, owner, person)).toEqual([]);
  expect(await toldOf(access, person.name)).toHaveLength(7);
});

test('the same role twice, a body with `role` and a correction without what was seen are refused; without `roles` all stays', async ({ stock, sites }) => {
  const access = new Access(stock.system);
  const owner = await access.owner();
  const { x, y } = sites;
  const first = forVenues('manager', x.venue);
  const twice = [first, forVenues('manager', y.venue)];
  const person = await addWithRoles(access, [first]);
  const known = knownOf(person);
  const fresh = () => ({ id: randomUUID(), name: personName(), position: 'повар', phone: newPhone() });
  const post = (body: object) => access.call('POST', '/api/users', { token: owner, body });
  const put = (body: object) => access.call('PUT', `/api/users/${person.id}`, { token: owner, body });
  const invalid = { status: 400, body: { error: 'invalid_request' } };
  const before = contentOf(access);
  expect(answerOf(await post({ ...fresh(), roles: twice }))).toMatchObject(invalid);
  expect(answerOf(await put({ ...known, roles: twice, seen: { ...known, roles: [first] } }))).toMatchObject(invalid);
  // A page of the version before must never believe that it has changed something.
  for (const role of [null, first]) {
    expect.soft(answerOf(await post({ ...fresh(), role }))).toMatchObject(invalid);
    expect.soft(answerOf(await put({ ...known, role, seen: { ...known, role: first } }))).toMatchObject(invalid);
  }
  expect((await put({ ...known, roles: [], seen: known })).status, 'what was there has to be said').toBe(400);
  expect(contentOf(access)).toBe(before);

  const renamed = await put({ ...known, position: 'пекарь', seen: known });
  expect(renamed.status, renamed.text).toBe(200);
  expect(await rolesInList(access, owner, person)).toEqual([shownRole('manager', { venues: [x.venue] })]);
  const without = fresh();
  expect((await post(without)).status).toBe(201);
  expect(await rolesInList(access, owner, without)).toEqual([]);
});

test('a correction on roles that are not there any more is refused, in any order of roles and places it is taken', async ({ stock, sites }) => {
  const access = new Access(stock.system);
  const owner = await access.owner();
  const { x, y } = sites;
  const first = [forVenues('manager', x.venue, y.venue), forGroup('accountant')];
  const person = await addWithRoles(access, first);
  const next = [forGroup('chef')];
  const stale = [[forVenues('manager', x.venue, y.venue)], [forVenues('manager', x.venue), forGroup('accountant')], []];
  const before = contentOf(access);
  for (const seen of stale) expect.soft(answerOf(await sendRoles(access, person, next, seen))).toMatchObject({ status: 409, body: { error: 'changed_meanwhile' } });
  expect(contentOf(access)).toBe(before);
  await changeRoles(access, person, next, [forGroup('accountant'), forVenues('manager', y.venue, x.venue)]);
  expect(await rolesInList(access, owner, person)).toEqual([shownRole('chef', 'group')]);
});

test('one role that cannot be written spoils the whole correction, and an owner keeps being only an owner', async ({ stock, sites }) => {
  const access = new Access(stock.system);
  const owner = await access.owner();
  const { x } = sites;
  const first = forVenues('manager', x.venue);
  const person = await addWithRoles(access, [first]);
  const other = await access.addUser();
  const known = knownOf(person);
  const before = contentOf(access);
  const unknown = await sendRoles(access, person, [forGroup('chef'), forVenues('buyer', { id: randomUUID() })], [first]);
  expect(unknown.status, unknown.text).toBe(404);
  const taken = await access.call('PUT', `/api/users/${person.id}`, { token: owner, body: { ...known, phone: other.phone, roles: [forGroup('chef')], seen: { ...known, roles: [first] } } });
  expect(taken.status, taken.text).toBe(409);
  expect(contentOf(access)).toBe(before);

  const vera = await addWithRoles(access, []);
  await access.makeOwner(vera.id);
  expect(answerOf(await sendRoles(access, vera, [forGroup('accountant')], []))).toMatchObject({ status: 409, body: { error: 'owner_keeps_role' } });
  expect(access.count('rms.user_roles', `user_id = '${vera.id}'`)).toBe(0);
  expect((await rolesInList(access, owner, vera))?.map(({ role }) => role)).toEqual(['owner']);
});

test('one role taken while the person is signed in: the other goes on with the same session', async ({ stock, sites }) => {
  const access = new Access(stock.system);
  const { x, z } = sites;
  const roles = [forVenues('manager', x.venue), forVenues('buyer', z.venue)] as const;
  const person = await hireWithRoles(access, roles);
  const status = async (path: string) => (await access.call('GET', path, { token: person.token })).status;
  const stockOfX = `/api/warehouses/${x.warehouse.id}/stock`;
  const receiptOfZ = `/api/documents/${z.receiptId}`;
  expect([await status(stockOfX), await status(receiptOfZ), await status('/api/morning')]).toEqual([200, 200, 200]);
  await changeRoles(access, person, [roles[1]], roles);
  // No role reaches the stock or the morning any more.
  expect([await status(stockOfX), await status(receiptOfZ), await status('/api/morning')]).toEqual([403, 200, 403]);
  await changeRoles(access, person, [roles[0]], [roles[1]]);
  expect([await status(stockOfX), await status(receiptOfZ), await status('/api/morning')]).toEqual([200, 404, 200]);
  const shown = await accessOfRoles(access, person.token);
  expect(shown && levelsAt(shown, x.venue.id)['stock']).toBe('decides');
  await changeRoles(access, person, [], [roles[0]]);
  expect(await accessOfRoles(access, person.token)).toBeNull();
  expect(answerOf(await access.call('GET', stockOfX, { token: person.token }))).toEqual(NOT_ALLOWED);
});
