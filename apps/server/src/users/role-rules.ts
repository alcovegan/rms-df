import type { AuditedRole, AuditedRoleChange, RoleByIds } from '../database/schema.ts';
import { refuse, type Refused } from '../stock/document-store.ts';
import type { PersonWithRole, StoredRole } from './stored-role.ts';

/** The cities and venues that there are, to check and to name the places of a role. */
export interface KnownPlaces {
  readonly cities: readonly { readonly id: string; readonly name: string }[];
  readonly venues: readonly { readonly id: string; readonly name: string; readonly cityId: string }[];
}

export interface WantedRole {
  /** Null: none. */
  readonly wanted: RoleByIds | null;
  /** What the owner has seen before they have chosen. Undefined for somebody new. */
  readonly seen?: RoleByIds | null;
}

export type RoleRefusal = Refused<'not_found' | 'changed_meanwhile' | 'owner_keeps_role'>;
export type PlannedRole = { readonly state: 'planned'; readonly change: Pick<AuditedRoleChange, 'earlier' | 'now'> } | { readonly state: 'unchanged' } | RoleRefusal;

/** Every place once and in one order, without the venues of a city that is named itself: two roles that say the same are equal then. */
export function tidyRole({ role, wholeGroup, cityIds, venueIds }: RoleByIds, { venues }: Pick<KnownPlaces, 'venues'>): RoleByIds {
  const inCities = new Set(cityIds);
  const covered = new Set(venues.filter(({ cityId }) => inCities.has(cityId)).map(({ id }) => id));
  return { role, wholeGroup, cityIds: [...inCities].toSorted(), venueIds: [...new Set(venueIds)].filter((id) => !covered.has(id)).toSorted() };
}

export function isSameRole(one: RoleByIds | null, other: RoleByIds | null, places: Pick<KnownPlaces, 'venues'>): boolean {
  const [first, second] = [one, other].map((role) => role && JSON.stringify(tidyRole(role, places)));
  return first === second;
}

function idsOf({ role, wholeGroup, cities, venues }: StoredRole): RoleByIds {
  return { role, wholeGroup, cityIds: cities.map(({ id }) => id), venueIds: venues.map(({ id }) => id) };
}

/** As the audit log keeps it. Undefined if one of the places does not exist. */
export function nameRole(role: RoleByIds, places: KnownPlaces): AuditedRole | undefined {
  const tidy = tidyRole(role, places);
  const namesOf = (ids: readonly string[], rows: KnownPlaces['cities']) => ids.flatMap((id) => rows.find((row) => row.id === id)?.name ?? []);
  const [cityNames, venueNames] = [namesOf(tidy.cityIds, places.cities), namesOf(tidy.venueIds, places.venues)];
  const isKnown = cityNames.length === tidy.cityIds.length && venueNames.length === tidy.venueIds.length;
  return isKnown ? { ...tidy, cityNames, venueNames } : undefined;
}

/** What becomes of the role of a person, or why it stays. */
export function planRole({ isOwner, role }: PersonWithRole, { wanted, seen }: WantedRole, places: KnownPlaces): PlannedRole {
  const now = wanted && nameRole(wanted, places);
  if (now === undefined) return refuse('not_found');
  if (isOwner) return wanted ? refuse('owner_keeps_role') : { state: 'unchanged' };
  const stored = role ? idsOf(role) : null;
  if (isSameRole(stored, wanted, places)) return { state: 'unchanged' };
  if (seen !== undefined && !isSameRole(stored, seen, places)) return refuse('changed_meanwhile');
  return { state: 'planned', change: { earlier: (stored && nameRole(stored, places)) ?? null, now } };
}
