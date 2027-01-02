import { GIVEN_ROLES } from '@rms/domain';

import type { AuditedRole, AuditedRoleChange, RoleByIds } from '../database/schema.ts';
import { refuse, type Refused } from '../stock/document-store.ts';
import type { PersonWithRoles, StoredRole } from './stored-role.ts';

/** The cities and venues that there are, to check and to name the places of a role. */
export interface KnownPlaces {
  readonly cities: readonly { readonly id: string; readonly name: string }[];
  readonly venues: readonly { readonly id: string; readonly name: string; readonly cityId: string }[];
}

export interface WantedRoles {
  /** All of them, each role once. Empty: none. */
  readonly wanted: readonly RoleByIds[];
  /** What the owner has seen before they have chosen. Undefined for somebody new. */
  readonly seen?: readonly RoleByIds[];
}

/** One role that is added (`earlier` is null), taken (`now` is null) or gets other places. */
export type RoleChange = Pick<AuditedRoleChange, 'earlier' | 'now'>;
export type RoleRefusal = Refused<'not_found' | 'changed_meanwhile' | 'owner_keeps_role'>;
export type PlannedRoles = { readonly state: 'planned'; readonly changes: readonly RoleChange[] } | { readonly state: 'unchanged' } | RoleRefusal;

/** Every place once and in one order, without the venues of a city that is named itself: two roles that say the same are equal then. */
function tidyRole({ role, wholeGroup, cityIds, venueIds }: RoleByIds, { venues }: Pick<KnownPlaces, 'venues'>): RoleByIds {
  const inCities = new Set(cityIds);
  const covered = new Set(venues.filter(({ cityId }) => inCities.has(cityId)).map(({ id }) => id));
  return { role, wholeGroup, cityIds: [...inCities].toSorted(), venueIds: [...new Set(venueIds)].filter((id) => !covered.has(id)).toSorted() };
}

export function isSameRole(one: RoleByIds, other: RoleByIds, places: Pick<KnownPlaces, 'venues'>): boolean {
  return JSON.stringify(tidyRole(one, places)) === JSON.stringify(tidyRole(other, places));
}

/** In any order. */
export function isSameRoles(some: readonly RoleByIds[], others: readonly RoleByIds[], places: Pick<KnownPlaces, 'venues'>): boolean {
  const [first, second] = [some, others].map((roles) => roles.map((role) => JSON.stringify(tidyRole(role, places))).toSorted());
  return JSON.stringify(first) === JSON.stringify(second);
}

function idsOf({ role, wholeGroup, cities, venues }: StoredRole): RoleByIds {
  return { role, wholeGroup, cityIds: cities.map(({ id }) => id), venueIds: venues.map(({ id }) => id) };
}

/** As the audit log keeps it. Undefined if one of the places does not exist. */
function nameRole(role: RoleByIds, places: KnownPlaces): AuditedRole | undefined {
  const tidy = tidyRole(role, places);
  const namesOf = (ids: readonly string[], rows: KnownPlaces['cities']) => ids.flatMap((id) => rows.find((row) => row.id === id)?.name ?? []);
  const [cityNames, venueNames] = [namesOf(tidy.cityIds, places.cities), namesOf(tidy.venueIds, places.venues)];
  const isKnown = cityNames.length === tidy.cityIds.length && venueNames.length === tidy.venueIds.length;
  return isKnown ? { ...tidy, cityNames, venueNames } : undefined;
}

/** What becomes of the roles of a person, role by role, or why all of them stay. */
export function planRoles({ isOwner, roles = [] }: PersonWithRoles, { wanted, seen }: WantedRoles, places: KnownPlaces): PlannedRoles {
  const next = wanted.flatMap((role) => nameRole(role, places) ?? []);
  if (next.length < wanted.length) return refuse('not_found');
  if (isOwner) return wanted.length > 0 ? refuse('owner_keeps_role') : { state: 'unchanged' };
  const stored = roles.map(idsOf);
  if (isSameRoles(stored, wanted, places)) return { state: 'unchanged' };
  if (seen !== undefined && !isSameRoles(stored, seen, places)) return refuse('changed_meanwhile');
  const changes = GIVEN_ROLES.flatMap((role): RoleChange[] => {
    const [before, now = null] = [stored.find((one) => one.role === role), next.find((one) => one.role === role)];
    const earlier = (before && nameRole(before, places)) ?? null;
    const isUnchanged = earlier && now ? isSameRole(earlier, now, places) : earlier === now;
    return isUnchanged ? [] : [{ earlier, now }];
  });
  return { state: 'planned', changes };
}
