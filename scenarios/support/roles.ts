import { randomUUID } from 'node:crypto';

import { expect } from '@playwright/test';

import { type Access, newPhone, PASSWORD, personName, type Person, type Reply, type SignedPerson, tokenOfReply, userOf } from './access.js';
import { mappingOf, parseObjects } from './json.js';

/**
 * Ticket 19: roles and places, asked like any program would ask. People are signed in by their invitation and never by
 * `sessions.ts`, which makes everybody an owner.
 */
export const ROLE_TITLES = {
  owner: 'Владелец',
  brand_manager: 'Бренд-менеджер',
  chef: 'Шеф-повар',
  purchasing_manager: 'Менеджер по закупкам',
  buyer: 'Закупщик',
  manager: 'Управляющий',
  assistant_manager: 'Помощник управляющего',
  accountant: 'Бухгалтер',
} as const;

export type RoleName = keyof typeof ROLE_TITLES;

/** As `POST` and `PUT /api/users` take it. */
export interface RoleBody {
  readonly role: string;
  readonly wholeGroup: boolean;
  readonly cityIds: readonly string[];
  readonly venueIds: readonly string[];
}

export const NOT_ALLOWED = { status: 403, body: { error: 'not_allowed' } };
export const OWNER_ONLY = { status: 403, body: { error: 'owner_only' } };

export function answerOf({ status, body }: { readonly status: number; readonly body: unknown }): { status: number; body: unknown } {
  return { status, body };
}

export function forGroup(role: RoleName): RoleBody {
  return { role, wholeGroup: true, cityIds: [], venueIds: [] };
}

export function forVenues(role: RoleName, ...venues: readonly { readonly id: string }[]): RoleBody {
  return { role, wholeGroup: false, cityIds: [], venueIds: venues.map(({ id }) => id) };
}

export function forCities(role: RoleName, ...cities: readonly { readonly id: string }[]): RoleBody {
  return { role, wholeGroup: false, cityIds: cities.map(({ id }) => id), venueIds: [] };
}

export interface Member extends SignedPerson {
  readonly role: RoleBody | null;
}

/** Added by an owner with this role, without signing in. */
export async function addWithRole(access: Access, role: RoleBody | null, name = personName(), ownerToken?: string): Promise<Person> {
  const person: Person = { id: randomUUID(), name, position: 'сотрудник', phone: newPhone() };
  const reply = await access.call('POST', '/api/users', { token: ownerToken ?? (await access.owner()), body: { ...person, role } });
  expect(reply.status, reply.text).toBe(201);
  return person;
}

/** The whole way of a new person with a role: added, invited, and the password chosen. */
export async function hireWithRole(access: Access, role: RoleBody | null, name?: string, ownerToken?: string): Promise<Member> {
  const owner = ownerToken ?? (await access.owner());
  const person = await addWithRole(access, role, name, owner);
  const { token } = await access.invite(person.id, owner);
  const reply = await access.accept(token, PASSWORD);
  expect(reply.status, reply.text).toBe(200);
  return { ...person, role, password: PASSWORD, token: tokenOfReply(reply) };
}

/** A correction that changes only the role. `seen`: what the one who corrects has seen. */
export async function sendRole(access: Access, person: Person, next: RoleBody | null, seen: RoleBody | null, ownerToken?: string): Promise<Reply> {
  const known = { name: person.name, position: person.position, phone: person.phone };
  return access.call('PUT', `/api/users/${person.id}`, { token: ownerToken ?? (await access.owner()), body: { ...known, role: next, seen: { ...known, role: seen } } });
}

export async function changeRole(access: Access, person: Person, next: RoleBody | null, seen: RoleBody | null): Promise<void> {
  const reply = await sendRole(access, person, next, seen);
  expect(reply.status, reply.text).toBe(200);
}

/** `access` of the session: null without a role. */
export async function grantOf(access: Access, token: string): Promise<unknown> {
  const reply = await access.session(token);
  expect(reply.status, reply.text).toBe(200);
  return userOf(reply)['access'];
}

export interface Named {
  readonly id: string;
  readonly name: string;
}

/** `role` of a person in the list of `/api/users`, places by name. */
export interface ShownRole {
  readonly role: string;
  readonly wholeGroup: boolean;
  readonly cities: readonly Named[];
  readonly venues: readonly Named[];
}

export function shownRole(role: string, places: { readonly cities?: readonly Named[]; readonly venues?: readonly Named[] } | 'group'): ShownRole {
  if (places === 'group') return { role, wholeGroup: true, cities: [], venues: [] };
  const named = (all: readonly Named[] = []) => all.map(({ id, name }) => ({ id, name }));
  return { role, wholeGroup: false, cities: named(places.cities), venues: named(places.venues) };
}

export async function personInList(access: Access, token: string, { id }: { readonly id: string }): Promise<Readonly<Record<string, unknown>> | undefined> {
  return (await access.users(token)).find((user) => user['id'] === id);
}

/** Sign-in of a person of a training group by their number. */
export async function signedInAs(access: Access, phone: string, password: string): Promise<string> {
  const reply = await access.signIn(phone, password);
  expect(reply.status, reply.text).toBe(200);
  return tokenOfReply(reply);
}

/** What the journal says about the roles of this person, the newest first, without when and who. */
export async function roleEntries(access: Access, name: string): Promise<Readonly<Record<string, unknown>>[]> {
  const entries = (await access.journalAbout(name)).filter(({ action }) => action === 'role_changed');
  // Entries of the journal carry their content next to who and when, or under `content`.
  return entries.map((entry) => ('content' in entry ? { ...entry, ...mappingOf(entry['content']) } : entry));
}

export function objectsIn(body: unknown, name: string): Readonly<Record<string, unknown>>[] {
  return parseObjects(JSON.stringify(mappingOf(body)[name] ?? null));
}


/** Section 5 of the product description, typed by hand: `D` decides, `W` within a limit, `P` proposes, `S` sees. */
const COLUMNS: readonly RoleName[] = ['owner', 'brand_manager', 'chef', 'purchasing_manager', 'buyer', 'manager', 'assistant_manager', 'accountant'];
const TABLE = {
  menu: 'D D P S - P P -',
  sale_prices: 'D D S - - W S S',
  recipes: 'D S D S - P S -',
  suppliers: 'D - S D S S S S',
  purchase_orders: 'D - - D - W P S',
  goods_receipts: 'D - - S D D D S',
  stock: 'D - S S - D P S',
  sales_and_shifts: 'D S S - - D S S',
  cost: 'S S S S - S - S',
  employees_and_roles: 'D - - - - D S -',
  period_closing: 'D - - - - - - D',
  group_structure: 'D - - - - - - -',
} as const;
export type Section = keyof typeof TABLE;
export const SECTION_NAMES = Object.keys(TABLE) as Section[];
const LETTERS = ['-', 'S', 'P', 'W', 'D'];
const LEVELS = ['none', 'sees', 'proposes', 'decides_within', 'decides'] as const;
export type Level = (typeof LEVELS)[number];

export const EVERY_ROLE = COLUMNS;

export function levelInTable(role: RoleName, section: Section): Level {
  const letter = TABLE[section].split(' ')[COLUMNS.indexOf(role)] ?? '';
  return LEVELS[LETTERS.indexOf(letter)] ?? 'none';
}

export function reachesInTable(role: RoleName, section: Section, needed: Level): boolean {
  return LEVELS.indexOf(levelInTable(role, section)) >= LEVELS.indexOf(needed);
}

/**
 * What `POST /api/purchase-orders` demands: a manager orders without a limit as long as nobody can set one (decided by the
 * user 2027-01-02). The one place of the scenarios.
 */
export const ORDERING_LEVEL: Level = 'decides_within';
