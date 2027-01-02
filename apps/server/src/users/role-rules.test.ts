import { describe, expect, test } from 'vitest';

import type { RoleByIds } from '../database/schema.ts';
import { isSameRole, type KnownPlaces } from './role-rules.ts';

const PLACES: KnownPlaces = {
  cities: [{ id: 'forest', name: 'Лесногорье' }, { id: 'river', name: 'Верхний Яр' }],
  venues: [
    { id: 'station', name: 'Самовар на Вокзальной', cityId: 'forest' },
    { id: 'market', name: 'Пироги на Рыночной', cityId: 'forest' },
    { id: 'bridge', name: 'Самовар на Заречной', cityId: 'river' },
  ],
};
const manager = (places: Partial<RoleByIds>): RoleByIds => ({ role: 'manager', wholeGroup: false, cityIds: [], venueIds: [], ...places });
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
});
