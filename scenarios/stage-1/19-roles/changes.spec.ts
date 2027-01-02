import { Access } from '../../support/access.js';
import { answerOf, changeRole, forCities, forVenues, grantOf, hireWithRole, NOT_ALLOWED, objectsIn } from '../../support/roles.js';
import { expect, test } from '../../support/roles-system.js';
import { Founder } from '../../support/structure-system.js';

/** A role that is given, changed or taken works with the next request, without signing in again. */
test.describe.configure({ mode: 'default', timeout: 120_000 });

/** The ids of the venues of the morning, or the refusal. */
async function venuesOf(access: Access, token: string): Promise<unknown> {
  const reply = await access.call('GET', '/api/morning', { token });
  return reply.status === 200 ? objectsIn(reply.body, 'venues').map(({ id }) => String(id)).toSorted() : answerOf(reply);
}

const idsOf = (...venues: readonly { readonly id: string }[]) => venues.map(({ id }) => id).toSorted();

test('with one session: nothing, then the role, another place, another role, and nothing again', async ({ stock, world }) => {
  const access = new Access(stock.system);
  const { a1, b1 } = world;
  const person = await hireWithRole(access, null);
  expect(await venuesOf(access, person.token)).toEqual(NOT_ALLOWED);
  const first = forVenues('manager', a1.venue);
  await changeRole(access, person, first, null);
  expect(await venuesOf(access, person.token)).toEqual(idsOf(a1.venue));
  const moved = forVenues('manager', b1.venue);
  await changeRole(access, person, moved, first);
  expect(await venuesOf(access, person.token)).toEqual(idsOf(b1.venue));
  expect((await access.call('GET', `/api/shifts/${a1.shiftId}`, { token: person.token })).status).toBe(404);
  const buying = forVenues('buyer', b1.venue);
  await changeRole(access, person, buying, moved);
  expect(await venuesOf(access, person.token)).toEqual(NOT_ALLOWED);
  expect(await grantOf(access, person.token)).toMatchObject({ role: 'buyer' });
  await changeRole(access, person, null, buying);
  expect(await grantOf(access, person.token)).toBeNull();
  expect((await access.call('GET', `/api/warehouses/${b1.warehouse.id}/stock`, { token: person.token })).status).toBe(403);
});

test('a role of a city works in a venue that is opened there later, a role of venues does not', async ({ stock }) => {
  const access = new Access(stock.system);
  const founder = new Founder(stock);
  const city = await founder.city();
  const first = await founder.venue({ cityId: city.id });
  const ofCity = await hireWithRole(access, forCities('manager', city));
  const ofVenue = await hireWithRole(access, forVenues('manager', first));
  expect(await venuesOf(access, ofCity.token)).toEqual(idsOf(first));
  const second = await founder.venue({ cityId: city.id });
  expect(await venuesOf(access, ofCity.token)).toEqual(idsOf(first, second));
  expect(await venuesOf(access, ofVenue.token)).toEqual(idsOf(first));
  expect((await access.call('GET', `/api/warehouses/${second.warehouse.id}/stock`, { token: ofCity.token })).status).toBe(200);
});

test('a venue that moves to another city leaves the role of the one and joins that of the other', async ({ stock }) => {
  const access = new Access(stock.system);
  const founder = new Founder(stock);
  const [from, to] = [await founder.city(), await founder.city()];
  const venue = await founder.venue({ cityId: from.id });
  const there = await founder.venue({ cityId: to.id });
  const old = await hireWithRole(access, forCities('manager', from));
  const next = await hireWithRole(access, forCities('manager', to));
  const moved = await founder.api.put('venue', venue.id, { name: venue.name, address: venue.address, cityId: to.id, seen: { name: venue.name, address: venue.address, cityId: from.id } }, await founder.user());
  expect(moved.status, JSON.stringify(moved.body)).toBe(200);
  expect(await venuesOf(access, old.token)).toEqual([]);
  expect(await venuesOf(access, next.token)).toEqual(idsOf(venue, there));
  expect((await access.call('GET', `/api/warehouses/${venue.warehouse.id}/stock`, { token: old.token })).status).toBe(404);
});
