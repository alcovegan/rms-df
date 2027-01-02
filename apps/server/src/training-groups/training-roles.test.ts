import { expect, test } from 'vitest';

import { groupC } from './group-c.ts';
import { groupM } from './group-m.ts';
import { withRole } from '../users/test-support/signed-in.ts';
import { findMissingRoles } from './training-roles.ts';

const { roles = [], users } = groupC;
const PEOPLE = users.map(({ id = '' }) => ({ id, isOwner: false }));
const [gleb, ...others] = roles;
if (!gleb) throw new Error('Group C has roles');

test.each([['М', groupM], ['С', groupC]])('everybody of group %s but the owner has a role at places of the group', (_name, group) => {
  const owners = new Set(group.access?.filter(({ isOwner }) => isOwner).map(({ userId }) => userId));
  expect(new Set(group.roles?.map(({ userId }) => userId))).toEqual(new Set(group.users.map(({ id }) => id).filter((id) => !owners.has(id ?? ''))));
  const [cities, venues] = [new Set(group.cities?.map(({ name }) => name)), new Set(group.venues.map(({ id }) => id))];
  for (const { cities: inCities = [], venueIds = [] } of group.roles ?? []) {
    expect(inCities.length + venueIds.length).toBeGreaterThan(0);
    expect([...inCities.filter((name) => !cities.has(name)), ...venueIds.filter((id) => !venues.has(id))]).toEqual([]);
  }
});

test('a group from before the roles gets all of them', () => {
  expect(findMissingRoles(PEOPLE, new Set(), roles)).toEqual(roles);
});

test.each([
  ['somebody who has another one', PEOPLE.map((one) => (one.id === gleb.userId ? { ...one, ...withRole({ role: 'chef', wholeGroup: true, cities: [], venues: [], worksIn: [] }) } : one)), new Set<string>()],
  ['an owner', PEOPLE.map((one) => (one.id === gleb.userId ? { ...one, isOwner: true } : one)), new Set<string>()],
  ['somebody who is not there', PEOPLE.filter(({ id }) => id !== gleb.userId), new Set<string>()],
  ['somebody whose role an owner has taken away', PEOPLE, new Set([gleb.userId])],
])('%s gets none', (_what, people, decidedAbout) => {
  expect(findMissingRoles(people, decidedAbout, roles)).toEqual(others);
});
