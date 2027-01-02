import { type GivenRole, type Grant, GROUP_SECTIONS, type GroupSection, type AccessLevel, levelOf, type Role, type Scope } from '@rms/domain';
import { and, type SQL, sql } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';

import { venueInScope } from '../access/scope.ts';
import { cities, userAccess, userRoleCities, userRoles, userRoleVenues, users, venues } from '../database/schema.ts';

export interface RolePlace {
  readonly id: string;
  readonly name: string;
}

/** Where a role was given for. Both lists are empty for the whole group, otherwise by name. */
export interface RolePlaces {
  readonly wholeGroup: boolean;
  readonly cities: readonly RolePlace[];
  readonly venues: readonly RolePlace[];
}

export interface StoredRole extends RolePlaces {
  readonly role: GivenRole;
  /** Every venue that it works in right now: its own ones and all that stand in its cities. Empty for the whole group. */
  readonly worksIn: readonly string[];
}

export interface PersonWithRole {
  readonly isOwner: boolean;
  /** Null or left out: none. */
  readonly role?: StoredRole | null;
}

/** An owner may have a row with a role from before. It does not count. */
export function grantOf({ isOwner, role }: PersonWithRole): Grant | undefined {
  if (isOwner) return { role: 'owner', scope: 'group' };
  return role ? { role: role.role, scope: role.wholeGroup ? 'group' : new Set(role.worksIn) } : undefined;
}

export interface ShownRole extends RolePlaces {
  readonly role: Role;
}

const OWNER: ShownRole = { role: 'owner', wholeGroup: true, cities: [], venues: [] };

export function showRole({ isOwner, role }: PersonWithRole): ShownRole | null {
  return isOwner ? OWNER : (role ?? null);
}

export interface ShownAccess {
  readonly role: Role;
  readonly scope: RolePlaces;
  readonly sections: Readonly<Record<GroupSection, AccessLevel>>;
}

/** Everything that a page has to know to decide what it shows to somebody. Null: nothing but themself. */
export function describeAccess(person: PersonWithRole): ShownAccess | null {
  const shown = showRole(person);
  if (!shown) return null;
  const { role, wholeGroup, cities: inCities, venues: inVenues } = shown;
  const sections = Object.fromEntries(GROUP_SECTIONS.map((section) => [section, levelOf(role, section)])) as Record<GroupSection, AccessLevel>;
  return { role, scope: { wholeGroup, cities: inCities, venues: inVenues }, sections };
}

/** Of a row of `venues`: the role of the row of `user_roles` was given for it or for its city. */
const IS_PLACE_OF_ROLE = sql`(${venues.id} in (select ${userRoleVenues.venueId} from ${userRoleVenues} where ${userRoleVenues.roleId} = ${userRoles.id})
  or ${venues.cityId} in (select ${userRoleCities.cityId} from ${userRoleCities} where ${userRoleCities.roleId} = ${userRoles.id}))`;

/**
 * The role of a query that joins `user_roles` from the left. Its places are only those in the scope of whoever reads it: a city
 * if one of their venues stands there.
 */
export function selectRole(scope: Scope): SQL<StoredRole | null> {
  const isVenueSeen = venueInScope(venues.id, scope);
  const isCitySeen = isVenueSeen && sql`exists (select from ${venues} where ${venues.cityId} = ${cities.id} and ${isVenueSeen})`;
  return sql<StoredRole | null>`case when ${userRoles.id} is not null then json_build_object(
    'role', ${userRoles.role},
    'wholeGroup', ${userRoles.wholeGroup},
    'cities', (select coalesce(json_agg(json_build_object('id', ${cities.id}, 'name', ${cities.name}) order by ${cities.name}, ${cities.id}), '[]'::json)
      from ${userRoleCities} join ${cities} on ${cities.id} = ${userRoleCities.cityId} where ${and(sql`${userRoleCities.roleId} = ${userRoles.id}`, isCitySeen)}),
    'venues', (select coalesce(json_agg(json_build_object('id', ${venues.id}, 'name', ${venues.name}) order by ${venues.name}, ${venues.id}), '[]'::json)
      from ${userRoleVenues} join ${venues} on ${venues.id} = ${userRoleVenues.venueId} where ${and(sql`${userRoleVenues.roleId} = ${userRoles.id}`, isVenueSeen)}),
    'worksIn', (select coalesce(json_agg(${venues.id}), '[]'::json) from ${venues} where ${and(IS_PLACE_OF_ROLE, isVenueSeen)})
  ) end`;
}

export interface Reader {
  readonly userId: string;
  readonly isOwner: boolean;
  readonly scope: Scope;
}

/**
 * Of a column with a person: the reader sees them in «Сотрудники». An owner sees everybody, the others see themselves and whoever
 * has a role that works in one of their venues, owners too. Undefined: everybody.
 */
export function personSeenBy(userId: AnyPgColumn | SQL, reader: Reader): SQL | undefined {
  if (reader.isOwner) return undefined;
  const worksWithReader = sql`exists (select from ${venues} where ${and(venueInScope(venues.id, reader.scope), sql`(${userAccess.isOwner} or ${userRoles.wholeGroup} or ${IS_PLACE_OF_ROLE})`)})`;
  return sql`(${userId} = ${reader.userId} or ${userId} in (
    select ${users.id} from ${users}
      left join ${userAccess} on ${userAccess.userId} = ${users.id}
      left join ${userRoles} on ${userRoles.userId} = ${users.id}
    where ${worksWithReader}))`;
}
