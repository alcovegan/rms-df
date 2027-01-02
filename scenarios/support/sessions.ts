import { createHash, randomBytes, randomUUID } from 'node:crypto';

import type { BrowserContext } from '@playwright/test';

import { query } from './database.js';
import { databaseContainer } from './docker.js';
import { mappingOf } from './json.js';

/**
 * Who a request of a helper and a page of a scenario are (ticket 18). The one place for it. A session is a row in the
 * database, in the form that the contract fixes, made once for a system and a person and kept. Requests carry it as the
 * cookie, without the header `x-rms-user`. The table of sessions is left out of the snapshots of `database.ts`.
 *
 * Whoever gets a session here is made an owner too (ticket 19): the scenarios of earlier tickets act as the people of the
 * training group and do everything, and they are not about access. A scenario about roles signs its people in by the
 * invitation, never through these helpers.
 */
export const SESSION_COOKIE = 'rms_session';
export const SESSION_TABLE = 'rms.user_sessions';
/** The one whom a scenario adds to a database without people, so that somebody can ask. */
export const GUEST = 'Гость сценариев';
/** Who reads and whose pages open, unless the scenario says otherwise. */
const USUAL_PERSON = 'Анна Волкова';
const SESSION_DAYS = 30;
const VERIFY_TIMEOUT_MS = 10_000;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export interface KnownSystem {
  readonly project: string;
  /** Where the API of the system is asked from Node. */
  readonly origin: string;
  readonly headers: Readonly<Record<string, string>>;
}

const systems = new Map<number, KnownSystem>();
/** By project and person. */
const tokens = new Map<string, string>();
/** Whose every token that was ever made here is. */
const issued = new Map<string, { readonly project: string; readonly userId: string }>();
const readers = new Map<string, string>();
const guests = new Map<string, string>();
const signedOut = new WeakSet<BrowserContext>();

/** @param ports The first one is asked for the API, pages may be opened on any of them. */
export function registerSystem(
  ports: readonly number[],
  { project, headers = {} }: Partial<KnownSystem> & Pick<KnownSystem, 'project'>,
): void {
  const system = { project, headers, origin: `http://127.0.0.1:${ports[0]}` };
  for (const port of ports) systems.set(port, system);
}

export function systemAt(url: string): KnownSystem | undefined {
  return systems.get(Number(new URL(url).port));
}

export function cookieOf(token: string): Record<string, string> {
  return { cookie: `${SESSION_COOKIE}=${token}` };
}

export function newToken(): string {
  return randomBytes(32).toString('base64url');
}

export function tokenHash(token: string): string {
  return createHash('sha256').update(token, 'ascii').digest('hex');
}

/** A database that a scenario has stopped or paused says nothing; any other failure is one of the scenarios. */
function unlessUnreachable<T>(system: KnownSystem, action: (container: string) => T): T | undefined {
  let container: string | undefined;
  try {
    container = databaseContainer(system.project);
    return action(container);
  } catch (error) {
    try {
      if (container !== undefined) query(container, 'select 1');
    } catch {
      return undefined;
    }
    if (container === undefined) return undefined;
    throw error;
  }
}

/** Rows for those of the people who are there. Returns their tokens. */
function insertSessions(system: KnownSystem, container: string, userIds: readonly string[]): ReadonlyMap<string, string> {
  const wanted = userIds.filter((id) => UUID.test(id)).map((id) => ({ id: id.toLowerCase(), token: newToken() }));
  if (wanted.length === 0) return new Map();
  const values = wanted.map(({ id, token }) => `('${tokenHash(token)}', '${id}')`).join(', ');
  const made = new Set(
    query(
      container,
      `insert into ${SESSION_TABLE} (token_hash, user_id, created_at, expires_at)
       select v.hash, u.id, now(), now() + interval '${SESSION_DAYS} days'
       from (values ${values}) as v (hash, id) join rms.users u on u.id::text = v.id returning user_id`,
    ).split('\n'),
  );
  makeOwners(container, [...made]);
  const result = new Map<string, string>();
  for (const { id, token } of wanted) {
    if (!made.has(id)) continue;
    result.set(id, token);
    issued.set(token, { project: system.project, userId: id });
    tokens.set(`${system.project} ${id}`, token);
  }
  return result;
}

/** Changes nothing for somebody who is one already, so a second session writes no second time. */
function makeOwners(container: string, userIds: readonly string[]): void {
  const ids = userIds.filter((id) => UUID.test(id));
  if (ids.length === 0) return;
  query(
    container,
    `insert into rms.user_access (user_id, is_owner) select id, true from rms.users where id in (${ids.map((id) => `'${id}'`).join(', ')})
     on conflict (user_id) do update set is_owner = true`,
  );
}

/** A row in another form than the server reads would make every later failure a riddle. */
async function verify(system: KnownSystem, token: string, userId: string): Promise<void> {
  let response: Response;
  try {
    response = await fetch(`${system.origin}/api/session`, {
      headers: { ...system.headers, ...cookieOf(token) },
      signal: AbortSignal.timeout(VERIFY_TIMEOUT_MS),
    });
  } catch {
    // Nobody answers: a scenario has stopped the server or keeps it busy. The request of the scenario will tell.
    return;
  }
  if (response.status === 401 || response.status === 404) {
    throw new Error(`The session made for ${userId} is not accepted: GET /api/session answered ${response.status}`);
  }
  if (response.status !== 200) return;
  const id = mappingOf(mappingOf(await response.json())['user'])['id'];
  if (id !== userId) throw new Error(`The session made for ${userId} is one of ${String(id)}`);
}

/** Undefined if there is no such person or the database does not answer. */
export async function tokenFor(system: KnownSystem, userId: string): Promise<string | undefined> {
  const id = userId.toLowerCase();
  const kept = tokens.get(`${system.project} ${id}`);
  if (kept !== undefined) return kept;
  const token = unlessUnreachable(system, (container) => insertSessions(system, container, [id]).get(id));
  if (token !== undefined) await verify(system, token, id);
  return token;
}

/**
 * The person who only asks. Somebody who is an owner already comes first, so that asking changes nothing where there is
 * one. A database without people gets a guest.
 */
function readerOf(system: KnownSystem): string | undefined {
  const kept = readers.get(system.project);
  if (kept !== undefined) return kept;
  return unlessUnreachable(system, (container) => {
    let id = query(
      container,
      `select u.id from rms.users u left join rms.user_access a on a.user_id = u.id
       order by coalesce(a.is_owner, false) desc, (u.name = '${USUAL_PERSON}') desc, (u.position = 'владелец') desc, u.name, u.id limit 1`,
    );
    if (id === '') {
      // Sorts after the ids of the training groups: some helpers copy the first row of a table.
      id = `ff${randomUUID().slice(2)}`;
      query(container, `insert into rms.users (id, name, position) values ('${id}', '${GUEST}', 'управляющий')`);
      guests.set(system.project, id);
    }
    readers.set(system.project, id);
    return id;
  });
}

async function readerToken(system: KnownSystem): Promise<string | undefined> {
  const reader = readerOf(system);
  return reader === undefined ? undefined : tokenFor(system, reader);
}

/** For a request that only asks. */
export async function readerHeaders(url: string): Promise<Record<string, string>> {
  const system = systemAt(url);
  const token = system && (await readerToken(system));
  return token === undefined ? {} : cookieOf(token);
}

/**
 * For a request in the name of a person. Without a person: no cookie and no header. Somebody whom the database does not
 * have cannot have a session, so only the header names them, and the server must refuse them all the same.
 */
export async function actorHeaders(url: string, person: { readonly id: string } | undefined): Promise<Record<string, string>> {
  if (person === undefined) return {};
  const system = systemAt(url);
  const token = system && (await tokenFor(system, person.id));
  return token === undefined ? { 'x-rms-user': person.id } : cookieOf(token);
}

/** Sessions of everybody who is there now, so that none is made while a scenario compares or while the database is away. */
export async function prepareSessions(port: number): Promise<void> {
  const system = systems.get(port);
  if (!system) throw new Error(`No system of the scenarios listens on ${port}`);
  const container = databaseContainer(system.project);
  const everybody = query(container, 'select id from rms.users')
    .split('\n')
    .filter((id) => id !== '' && !tokens.has(`${system.project} ${id}`));
  insertSessions(system, container, everybody);
  const reader = readerOf(system);
  if (reader === undefined) throw new Error('The database of the system does not answer');
  const token = await tokenFor(system, reader);
  if (token === undefined) throw new Error(`No session for ${reader}`);
  await verify(system, token, reader);
}

/** After people or sessions were taken out of the database behind the back of the server. */
export function forgetSessions(project: string): void {
  for (const key of tokens.keys()) if (key.startsWith(`${project} `)) tokens.delete(key);
  readers.delete(project);
}

/** The guest stays through `group:create`: for a page that is open while the group is made and must stay signed in. */
export function keepGuest(project: string): void {
  guests.delete(project);
}

/** The database is again as if nobody had asked. */
export function dismissGuest(project: string): void {
  const id = guests.get(project);
  if (id === undefined) return;
  const container = databaseContainer(project);
  for (const table of [SESSION_TABLE, 'rms.user_access']) query(container, `delete from ${table} where user_id = '${id}'`);
  query(container, `delete from rms.users where id = '${id}'`);
  guests.delete(project);
  forgetSessions(project);
}

/** Asks in a database without people and leaves it without people, for `group:create` or a comparison that follows. */
export async function withGuest<T>(port: number, action: () => Promise<T>): Promise<T> {
  const system = systems.get(port);
  if (!system) throw new Error(`No system of the scenarios listens on ${port}`);
  forgetSessions(system.project);
  await readerToken(system);
  if (!guests.has(system.project)) throw new Error('The database has people already');
  try {
    return await action();
  } finally {
    dismissGuest(system.project);
  }
}

/** Pages of this browser are opened as they are, without a session of the helpers: for the scenarios of signing in. */
export function leaveSignedOut(context: BrowserContext): void {
  signedOut.add(context);
}

export async function putSession(context: BrowserContext, url: string, token: string): Promise<void> {
  const { origin } = new URL(url);
  await context.addCookies([{ name: SESSION_COOKIE, value: token, url: `${origin}/`, httpOnly: true, sameSite: 'Lax' }]);
}

export async function sessionCookie(context: BrowserContext): Promise<string | undefined> {
  return (await context.cookies()).find(({ name }) => name === SESSION_COOKIE)?.value;
}

/** Who the helpers have made this browser be in this system. */
export async function signedInAs(context: BrowserContext, system: KnownSystem): Promise<string | undefined> {
  const owner = issued.get((await sessionCookie(context)) ?? '');
  return owner?.project === system.project ? owner.userId : undefined;
}

/**
 * Before the first address is opened. A session that the scenario has chosen stays, and so does one that the page has got
 * by itself. One of another system or one that has been forgotten gives way.
 */
export async function ensurePerson(context: BrowserContext, url: string): Promise<void> {
  const system = systemAt(url);
  if (!system || signedOut.has(context)) return;
  const current = await sessionCookie(context);
  if (current !== undefined) {
    const owner = issued.get(current);
    if (!owner || (owner.project === system.project && tokens.get(`${owner.project} ${owner.userId}`) === current)) return;
  }
  const token = await readerToken(system);
  if (token !== undefined) await putSession(context, url, token);
}
