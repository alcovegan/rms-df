import { describe, expect, test } from 'vitest';

import type { RoleByIds } from '../database/schema.ts';
import { isSameRole, type KnownPlaces, planRole } from './role-rules.ts';
import type { PersonWithRole } from './stored-role.ts';

const PLACES: KnownPlaces = {
  cities: [{ id: 'forest', name: 'Лесногорье' }, { id: 'river', name: 'Верхний Яр' }],
  venues: [
    { id: 'station', name: 'Самовар на Вокзальной', cityId: 'forest' },
    { id: 'market', name: 'Пироги на Рыночной', cityId: 'forest' },
    { id: 'bridge', name: 'Самовар на Заречной', cityId: 'river' },
  ],
};
const manager = (places: Partial<RoleByIds>): RoleByIds => ({ role: 'manager', wholeGroup: false, cityIds: [], venueIds: [], ...places });
const NOBODY: PersonWithRole = { isOwner: false };
const DARIA: PersonWithRole = { isOwner: false, role: { role: 'manager', wholeGroup: false, cities: [], venues: [{ id: 'bridge', name: 'Самовар на Заречной' }], worksIn: ['bridge'] } };
const DARIAS = manager({ venueIds: ['bridge'] });

describe('two roles are the same', () => {
  test.each<[string, RoleByIds, RoleByIds, boolean]>([
    ['in another order', manager({ venueIds: ['station', 'bridge'] }), manager({ venueIds: ['bridge', 'station'] }), true],
    ['with a place twice', manager({ cityIds: ['river', 'river'] }), manager({ cityIds: ['river'] }), true],
    ['with a venue of a city that is named too', manager({ cityIds: ['forest'], venueIds: ['market'] }), manager({ cityIds: ['forest'] }), true],
    ['with a venue of another city', manager({ cityIds: ['forest'], venueIds: ['bridge'] }), manager({ cityIds: ['forest'] }), false],
    ['with all venues of a city instead of the city', manager({ cityIds: ['river'] }), manager({ venueIds: ['bridge'] }), false],
    ['at the same place', DARIAS, { ...DARIAS, role: 'chef' }, false],
  ])('%s: %j and %j, %s', (_what, one, other, expected) => {
    expect(isSameRole(one, other, PLACES)).toBe(expected);
  });

  test('and none is only none', () => {
    expect([isSameRole(null, null, PLACES), isSameRole(null, DARIAS, PLACES)]).toEqual([true, false]);
  });
});

test('the first role is written down with the names of its places, without those that say nothing new', () => {
  expect(planRole(NOBODY, { wanted: manager({ cityIds: ['forest'], venueIds: ['bridge', 'market'] }), seen: null }, PLACES)).toEqual({
    state: 'planned',
    change: { earlier: null, now: { role: 'manager', wholeGroup: false, cityIds: ['forest'], cityNames: ['Лесногорье'], venueIds: ['bridge'], venueNames: ['Самовар на Заречной'] } },
  });
});

test('another role and none at all tell what was there before', () => {
  const earlier = { ...DARIAS, cityNames: [], venueNames: ['Самовар на Заречной'] };
  expect(planRole(DARIA, { wanted: null, seen: DARIAS }, PLACES)).toEqual({ state: 'planned', change: { earlier, now: null } });
  expect(planRole(DARIA, { wanted: { role: 'accountant', wholeGroup: true, cityIds: [], venueIds: [] }, seen: DARIAS }, PLACES)).toMatchObject({ change: { earlier, now: { role: 'accountant', wholeGroup: true } } });
});

test('what is there already changes nothing, whatever was seen', () => {
  expect(planRole(DARIA, { wanted: DARIAS, seen: null }, PLACES)).toEqual({ state: 'unchanged' });
  expect(planRole(NOBODY, { wanted: null, seen: DARIAS }, PLACES)).toEqual({ state: 'unchanged' });
});

test.each<[string, PersonWithRole, RoleByIds | null, RoleByIds | null, string]>([
  ['somebody else has changed it', DARIA, manager({ cityIds: ['forest'] }), null, 'changed_meanwhile'],
  ['nobody knows the venue', DARIA, manager({ venueIds: ['bridge', 'unknown'] }), DARIAS, 'not_found'],
  ['nobody knows the city', NOBODY, manager({ cityIds: ['unknown'] }), null, 'not_found'],
  ['the person is an owner', { isOwner: true }, DARIAS, null, 'owner_keeps_role'],
])('%s', (_what, person, wanted, seen, reason) => {
  expect(planRole(person, { wanted, seen }, PLACES)).toMatchObject({ state: 'refused', reason });
});

test('an owner has no role to take away, even if there is a row from before', () => {
  expect(planRole({ ...DARIA, isOwner: true }, { wanted: null, seen: null }, PLACES)).toEqual({ state: 'unchanged' });
});
