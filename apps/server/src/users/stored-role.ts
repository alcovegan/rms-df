import { type AccessLevel, GIVEN_ROLES, type GivenRole, type Grant, GROUP_SECTIONS, type GroupSection, levelAt, type Role, type Scope } from '@rms/domain';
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
  readonly worksIn: readonly { readonly id: string; readonly cityId: string }[];
}

export interface PersonWithRoles {
  readonly isOwner: boolean;
  /** Each role once, in any order. Empty or left out: none. */
  readonly roles?: readonly StoredRole[];
}

/** An owner may have rows with roles from before. They do not count. */
export function grantsOf({ isOwner, roles = [] }: PersonWithRoles): readonly Grant[] {
  if (isOwner) return [{ role: 'owner', scope: 'group' }];
  return roles.map(({ role, wholeGroup, worksIn }) => ({ role, scope: wholeGroup ? 'group' : new Set(worksIn.map(({ id }) => id)) }));
}

export interface ShownRole extends RolePlaces {
  readonly role: Role;
}

const OWNER: ShownRole = { role: 'owner', wholeGroup: true, cities: [], venues: [] };

/** In the order of the table of roles. */
export function showRoles({ isOwner, roles = [] }: PersonWithRoles): ShownRole[] {
  if (isOwner) return [OWNER];
  return roles
    .toSorted((one, other) => GIVEN_ROLES.indexOf(one.role) - GIVEN_ROLES.indexOf(other.role))
    .map(({ role, wholeGroup, cities: inCities, venues: inVenues }) => ({ role, wholeGroup, cities: inCities, venues: inVenues }));
}

type Levels = Readonly<Record<GroupSection, AccessLevel>>;

/** What a page of the version before ticket 20 reads. Without it that page would say «Роли пока нет» or «Вход». Remove it with the next version. */
interface AccessOfBefore {
  readonly role: Role;
  readonly scope: RolePlaces;
  readonly sections: Levels;
}

export interface ShownAccess extends Partial<AccessOfBefore> {
  readonly roles: ShownRole[];
  /** What the roles for the whole group give, also for what belongs to no venue. */
  readonly everywhere: Levels;
  /** Every venue that a role for some places works in, with the highest level of each section there, `everywhere` included. */
  readonly venues: { readonly id: string; readonly cityId: string; readonly levels: Levels }[];
}

/** Everything that a page has to know to decide what it shows to somebody. Null: nothing but themself. */
export function describeAccess(person: PersonWithRoles): ShownAccess | null {
  const roles = showRoles(person);
  const [first, second] = roles;
  if (!first) return null;
  const grants = grantsOf(person);
  const levelsAt = (place: string | null, of = grants) => Object.fromEntries(GROUP_SECTIONS.map((section) => [section, levelAt(of, section, place)])) as Levels;
  const cityOf = new Map((person.isOwner ? [] : (person.roles ?? [])).flatMap(({ worksIn }) => worksIn.map(({ id, cityId }) => [id, cityId] as const)));
  const { role, ...scope } = first;
  return {
    roles,
    everywhere: levelsAt(null),
    // In one order: the page goes by it that nothing has changed.
    venues: [...cityOf].toSorted(([one], [other]) => (one < other ? -1 : 1)).map(([id, cityId]) => ({ id, cityId, levels: levelsAt(id) })),
    ...(!second && { role, scope, sections: levelsAt(null, [{ role, scope: 'group' }]) }),
  };
}

/** Of a row of `venues`: the role of the row of `user_roles` was given for it or for its city. */
const IS_PLACE_OF_ROLE = sql`(${venues.id} in (select ${userRoleVenues.venueId} from ${userRoleVenues} where ${userRoleVenues.roleId} = ${userRoles.id})
  or ${venues.cityId} in (select ${userRoleCities.cityId} from ${userRoleCities} where ${userRoleCities.roleId} = ${userRoles.id}))`;

/**
 * All roles of the person in this column that work in the scope of whoever reads it, and of their places only those in that scope:
 * a city if one of the venues stands there. Of a query with more than one table: of a single one Drizzle leaves out its name.
 */
export function selectRoles(userId: AnyPgColumn, scope: Scope): SQL<StoredRole[]> {
  const isVenueSeen = venueInScope(venues.id, scope);
  const isCitySeen = isVenueSeen && sql`exists (select from ${venues} where ${venues.cityId} = ${cities.id} and ${isVenueSeen})`;
  const worksHere = isVenueSeen && sql`(${userRoles.wholeGroup} or exists (select from ${venues} where ${IS_PLACE_OF_ROLE} and ${isVenueSeen}))`;
  return sql<StoredRole[]>`(select coalesce(json_agg(json_build_object(
    'role', ${userRoles.role},
    'wholeGroup', ${userRoles.wholeGroup},
    'cities', (select coalesce(json_agg(json_build_object('id', ${cities.id}, 'name', ${cities.name}) order by ${cities.name}, ${cities.id}), '[]'::json)
      from ${userRoleCities} join ${cities} on ${cities.id} = ${userRoleCities.cityId} where ${and(sql`${userRoleCities.roleId} = ${userRoles.id}`, isCitySeen)}),
    'venues', (select coalesce(json_agg(json_build_object('id', ${venues.id}, 'name', ${venues.name}) order by ${venues.name}, ${venues.id}), '[]'::json)
      from ${userRoleVenues} join ${venues} on ${venues.id} = ${userRoleVenues.venueId} where ${and(sql`${userRoleVenues.roleId} = ${userRoles.id}`, isVenueSeen)}),
    'worksIn', (select coalesce(json_agg(json_build_object('id', ${venues.id}, 'cityId', ${venues.cityId})), '[]'::json) from ${venues} where ${and(IS_PLACE_OF_ROLE, isVenueSeen)})
  )), '[]'::json) from ${userRoles} where ${and(sql`${userRoles.userId} = ${userId}`, worksHere)})`;
}

export interface Reader {
  readonly userId: string;
  readonly isOwner: boolean;
  /** Where they see «Сотрудники». */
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
