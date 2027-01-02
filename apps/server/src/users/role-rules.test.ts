import { describe, expect, test } from 'vitest';

import type { RoleByIds } from '../database/schema.ts';
import { isSameRole, isSameRoles, type KnownPlaces, planRoles } from './role-rules.ts';
import type { PersonWithRoles } from './stored-role.ts';

const PLACES: KnownPlaces = {
  cities: [{ id: 'forest', name: 'Лесногорье' }, { id: 'river', name: 'Верхний Яр' }],
  venues: [
    { id: 'station', name: 'Самовар на Вокзальной', cityId: 'forest' },
    { id: 'market', name: 'Пироги на Рыночной', cityId: 'forest' },
    { id: 'bridge', name: 'Самовар на Заречной', cityId: 'river' },
  ],
};
const manager = (places: Partial<RoleByIds>): RoleByIds => ({ role: 'manager', wholeGroup: false, cityIds: [], venueIds: [], ...places });
const NOBODY: PersonWithRoles = { isOwner: false };
const DARIAS = manager({ venueIds: ['bridge'] });
const DARIAS_NAMED = { ...DARIAS, cityNames: [], venueNames: ['Самовар на Заречной'] };
const MANAGER = { role: 'manager', wholeGroup: false, cities: [], venues: [{ id: 'bridge', name: 'Самовар на Заречной' }], worksIn: [{ id: 'bridge', cityId: 'river' }] } as const;
const DARIA: PersonWithRoles = { isOwner: false, roles: [MANAGER] };
const BUYERS: RoleByIds = { role: 'buyer', wholeGroup: false, cityIds: ['forest'], venueIds: [] };
const BUYERS_NAMED = { ...BUYERS, cityNames: ['Лесногорье'], venueNames: [] };
const BUYER = { role: 'buyer', wholeGroup: false, cities: [{ id: 'forest', name: 'Лесногорье' }], venues: [], worksIn: [] } as const;
const NINA: PersonWithRoles = { isOwner: false, roles: [BUYER, MANAGER] };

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

  test('and so are several of them, in any order', () => {
    expect(isSameRoles([DARIAS, BUYERS], [BUYERS, DARIAS], PLACES)).toBe(true);
    expect(isSameRoles([], [], PLACES)).toBe(true);
    for (const others of [[], [DARIAS], [DARIAS, { ...BUYERS, cityIds: ['river'] }], [DARIAS, DARIAS]]) expect(isSameRoles([DARIAS, BUYERS], others, PLACES)).toBe(false);
  });
});

test('the first role is written down with the names of its places, without those that say nothing new', () => {
  expect(planRoles(NOBODY, { wanted: [manager({ cityIds: ['forest'], venueIds: ['bridge', 'market'] })], seen: [] }, PLACES)).toEqual({
    state: 'planned',
    changes: [{ earlier: null, now: { role: 'manager', wholeGroup: false, cityIds: ['forest'], cityNames: ['Лесногорье'], venueIds: ['bridge'], venueNames: ['Самовар на Заречной'] } }],
  });
});

describe('a change for each role, and none for one that stays', () => {
  test('one more', () => {
    expect(planRoles(DARIA, { wanted: [BUYERS, DARIAS], seen: [DARIAS] }, PLACES)).toEqual({ state: 'planned', changes: [{ earlier: null, now: BUYERS_NAMED }] });
  });

  test('one less', () => {
    expect(planRoles(NINA, { wanted: [DARIAS], seen: [DARIAS, BUYERS] }, PLACES)).toEqual({ state: 'planned', changes: [{ earlier: BUYERS_NAMED, now: null }] });
  });

  test('other places', () => {
    const now = { ...BUYERS, cityIds: ['river'] };
    expect(planRoles(NINA, { wanted: [DARIAS, now], seen: [BUYERS, DARIAS] }, PLACES)).toEqual({ state: 'planned', changes: [{ earlier: BUYERS_NAMED, now: { ...now, cityNames: ['Верхний Яр'], venueNames: [] } }] });
  });

  test('another role in the place of one is two changes, in the order of the table of roles', () => {
    const accountant: RoleByIds = { role: 'accountant', wholeGroup: true, cityIds: [], venueIds: [] };
    expect(planRoles(DARIA, { wanted: [accountant], seen: [DARIAS] }, PLACES)).toEqual({ state: 'planned', changes: [{ earlier: DARIAS_NAMED, now: null }, { earlier: null, now: { ...accountant, cityNames: [], venueNames: [] } }] });
  });

  test('all of them taken', () => {
    expect(planRoles(NINA, { wanted: [], seen: [DARIAS, BUYERS] }, PLACES)).toEqual({ state: 'planned', changes: [{ earlier: BUYERS_NAMED, now: null }, { earlier: DARIAS_NAMED, now: null }] });
  });
});

test('what is there already changes nothing, whatever was seen', () => {
  expect(planRoles(NINA, { wanted: [DARIAS, BUYERS], seen: [] }, PLACES)).toEqual({ state: 'unchanged' });
  expect(planRoles(NOBODY, { wanted: [], seen: [DARIAS] }, PLACES)).toEqual({ state: 'unchanged' });
});

test.each<[string, PersonWithRoles, readonly RoleByIds[], readonly RoleByIds[], string]>([
  ['somebody else has changed it', DARIA, [manager({ cityIds: ['forest'] })], [], 'changed_meanwhile'],
  ['somebody else has added one more', NINA, [], [DARIAS], 'changed_meanwhile'],
  ['nobody knows the venue', DARIA, [BUYERS, manager({ venueIds: ['bridge', 'unknown'] })], [DARIAS], 'not_found'],
  ['nobody knows the city', NOBODY, [manager({ cityIds: ['unknown'] })], [], 'not_found'],
  ['the person is an owner', { isOwner: true }, [DARIAS], [], 'owner_keeps_role'],
])('%s', (_what, person, wanted, seen, reason) => {
  expect(planRoles(person, { wanted, seen }, PLACES)).toMatchObject({ state: 'refused', reason });
});

test('an owner has no role to take away, even if there is a row from before', () => {
  expect(planRoles({ ...DARIA, isOwner: true }, { wanted: [], seen: [] }, PLACES)).toEqual({ state: 'unchanged' });
});
