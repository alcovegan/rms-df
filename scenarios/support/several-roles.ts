import { randomUUID } from 'node:crypto';

import { expect } from '@playwright/test';

import { type Access, newPhone, PASSWORD, personName, type Person, type Reply, type SignedPerson, tokenOfReply, userOf } from './access.js';
import { mappingOf } from './json.js';
import { EVERY_ROLE, type Level, LEVELS, levelInTable, personInList, type RoleBody, type RoleName, type Section, SECTION_NAMES, type ShownRole } from './roles.js';

/**
 * Ticket 20: a person with several roles, asked in the form that the contract of the ticket fixes. Whoever needs one role
 * only, before and after the ticket, asks through `roles.ts`.
 */
export type Levels = Readonly<Record<Section, Level>>;

/** A venue as the rules about places see it. */
export interface Place {
  readonly id: string;
  readonly cityId: string;
}

export function placeOf({ venue, city }: { readonly venue: { readonly id: string }; readonly city: { readonly id: string } }): Place {
  return { id: venue.id, cityId: city.id };
}

export function worksIn({ wholeGroup, cityIds, venueIds }: RoleBody, { id, cityId }: Place): boolean {
  return wholeGroup || cityIds.includes(cityId) || venueIds.includes(id);
}

/** The highest level of each section among these roles, by the table of the spec. */
export function highestOf(roles: readonly RoleName[]): Levels {
  const highest = (section: Section): Level => LEVELS[Math.max(0, ...roles.map((role) => LEVELS.indexOf(levelInTable(role, section))))] ?? 'none';
  return Object.fromEntries(SECTION_NAMES.map((section) => [section, highest(section)])) as Record<Section, Level>;
}

export function reaches(level: Level, needed: Level): boolean {
  return LEVELS.indexOf(level) >= LEVELS.indexOf(needed);
}

/** In a venue, or with `null` for what belongs to no venue. */
export function expectedLevels(roles: readonly RoleBody[], place: Place | null): Levels {
  const working = roles.filter((role) => (place === null ? role.wholeGroup : worksIn(role, place)));
  return highestOf(working.map(({ role }) => role as RoleName));
}

/** In the order of the table of the spec, as `access` of the session lists them. */
export function inTableOrder(roles: readonly string[]): string[] {
  return EVERY_ROLE.filter((role) => roles.includes(role));
}

export interface RolesAccess {
  readonly roles: readonly ShownRole[];
  readonly everywhere: Levels;
  readonly venues: readonly { readonly id: string; readonly cityId: string; readonly levels: Levels }[];
}

/** `access` of the session: null without a role. */
export async function accessOfRoles(access: Access, token: string): Promise<RolesAccess | null> {
  const reply = await access.session(token);
  expect(reply.status, reply.text).toBe(200);
  const told = userOf(reply)['access'];
  if (told === null) return null;
  const { roles, everywhere, venues } = mappingOf(told);
  expect(Array.isArray(roles) && Array.isArray(venues), `access of several roles: ${reply.text}`).toBe(true);
  return { roles, everywhere, venues } as RolesAccess;
}

/** What the session says about one venue: where it lists none, `everywhere` says it all. */
export function levelsAt({ venues, everywhere }: RolesAccess, venueId: string): Levels {
  return venues.find(({ id }) => id === venueId)?.levels ?? everywhere;
}

/** `roles` of a person in `/api/users`, undefined if the person is not in the list. */
export async function rolesInList(access: Access, token: string, person: { readonly id: string }): Promise<readonly ShownRole[] | undefined> {
  const found = await personInList(access, token, person);
  if (!found) return undefined;
  expect(Array.isArray(found['roles']), `roles of ${JSON.stringify(found)}`).toBe(true);
  return found['roles'] as readonly ShownRole[];
}

export async function addWithRoles(access: Access, roles: readonly RoleBody[], name = personName()): Promise<Person> {
  const person: Person = { id: randomUUID(), name, position: 'сотрудник', phone: newPhone() };
  const reply = await access.call('POST', '/api/users', { token: await access.owner(), body: { ...person, roles } });
  expect(reply.status, reply.text).toBe(201);
  return person;
}

export interface RolesMember extends SignedPerson {
  readonly roles: readonly RoleBody[];
}

/** The whole way of a new person: added with the roles, invited, and the password chosen. */
export async function hireWithRoles(access: Access, roles: readonly RoleBody[], name?: string): Promise<RolesMember> {
  const person = await addWithRoles(access, roles, name);
  const { token } = await access.invite(person.id);
  const reply = await access.accept(token, PASSWORD);
  expect(reply.status, reply.text).toBe(200);
  return { ...person, roles, password: PASSWORD, token: tokenOfReply(reply) };
}

export function knownOf({ name, position, phone }: Person): { name: string; position: string; phone: string } {
  return { name, position, phone };
}

/** A correction that changes only the roles. `seen`: what the one who corrects has seen. */
export async function sendRoles(access: Access, person: Person, next: readonly RoleBody[], seen: readonly RoleBody[]): Promise<Reply> {
  const known = knownOf(person);
  return access.call('PUT', `/api/users/${person.id}`, { token: await access.owner(), body: { ...known, roles: next, seen: { ...known, roles: seen } } });
}

export async function changeRoles(access: Access, person: Person, next: readonly RoleBody[], seen: readonly RoleBody[]): Promise<void> {
  const reply = await sendRoles(access, person, next, seen);
  expect(reply.status, reply.text).toBe(200);
}
