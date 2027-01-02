import { randomBytes, randomInt, randomUUID } from 'node:crypto';

import { expect } from '@playwright/test';

import { query } from './database.js';
import { mappingOf, parseObjects } from './json.js';
import { SESSION_COOKIE, systemAt, tokenFor } from './sessions.js';
import type { DevSystem } from './system.js';

/** Ticket 18: signing in, people and invitations, asked like any program would ask. */
export const TRAINING_PASSWORD = 'rms-training';
export const PASSWORD = 'длинный пароль 18';
const REQUEST_TIMEOUT_MS = 30_000;
const LINK = /(https?:\/\/[^\s"'«»]+?)\/invite#([A-Za-z0-9_-]{43})/;

export interface Reply {
  readonly status: number;
  readonly body: unknown;
  readonly headers: Headers;
  readonly text: string;
}

export interface CallOptions {
  /** Of the cookie. */
  readonly token?: string;
  readonly headers?: Readonly<Record<string, string>>;
  /** A text goes as it is, everything else as JSON. */
  readonly body?: unknown;
}

export async function call(origin: string, method: string, path: string, { token, headers = {}, body }: CallOptions = {}): Promise<Reply> {
  const response = await fetch(`${origin}${path}`, {
    method,
    headers: {
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...(token === undefined ? {} : { cookie: `${SESSION_COOKIE}=${token}` }),
      ...headers,
    },
    ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  const text = await response.text();
  let parsed: unknown = text;
  try {
    parsed = text === '' ? undefined : JSON.parse(text);
  } catch {
    // Not JSON: the assertions of the scenario show the text.
  }
  return { status: response.status, body: parsed, headers: response.headers, text };
}

/** The whole `set-cookie` line of the session, if the answer has one. */
export function sessionSetCookie({ headers }: Reply): string | undefined {
  return headers.getSetCookie().find((line) => line.startsWith(`${SESSION_COOKIE}=`));
}

export function tokenOfReply(reply: Reply): string {
  const token = sessionSetCookie(reply)?.split(';')[0]?.slice(SESSION_COOKIE.length + 1);
  if (!token) throw new Error(`No session in the answer ${reply.status}: ${reply.text}`);
  return token;
}

export function userOf(reply: Reply): Readonly<Record<string, unknown>> {
  return mappingOf(mappingOf(reply.body)['user']);
}

/** A number of Russia that nobody else in any run is likely to have, as it is kept. */
export function newPhone(): string {
  return `+79${String(randomInt(1_000_000_000)).padStart(9, '0')}`;
}

/** `+79001234567` as «+7 900 123-45-67». */
export function shownPhone(phone: string): string {
  return phone.replace(/^\+7(\d{3})(\d{3})(\d{2})(\d{2})$/, '+7 $1 $2-$3-$4');
}

export function personName(first = 'Марфа'): string {
  return `${first} ${randomBytes(4).toString('hex')} Проверкина`;
}

export interface Person {
  readonly id: string;
  readonly name: string;
  readonly position: string;
  readonly phone: string;
}

export interface SignedPerson extends Person {
  readonly password: string;
  /** Of the session that accepting the invitation has given. */
  readonly token: string;
}

export interface Invitation {
  readonly token: string;
  readonly expiresAt: string;
}

export interface InviteLink {
  readonly address: string;
  readonly token: string;
}

export function linkIn(output: string): InviteLink {
  const [, address, token] = LINK.exec(output) ?? [];
  if (!address || !token) throw new Error(`There is no link of an invitation in: ${output}`);
  return { address, token };
}

/** Whom ticket 19 adds to the training group С. */
export const PURCHASERS_OF_GROUP_C: readonly string[] = ['Зоя Орлова', 'Игорь Лапин'];
/** And ticket 20: she has two roles. */
export const SEVERAL_ROLES_OF_GROUP_C = 'Нина Ершова';
/** Whom later tickets have added to the group С. */
export const ADDED_TO_GROUP_C: readonly string[] = [...PURCHASERS_OF_GROUP_C, SEVERAL_ROLES_OF_GROUP_C];
/** What the group may have of them, in the order of the alphabet: before ticket 19, with it, and with ticket 20. */
export const ADDITIONS_TO_GROUP_C: readonly (readonly string[])[] = [[], PURCHASERS_OF_GROUP_C, ADDED_TO_GROUP_C];

/** One running system and the people of a scenario. Nobody of the training group is signed out or locked by them. */
export class Access {
  readonly origin: string;
  readonly webUrl: string;
  readonly container: string;
  readonly system: DevSystem;

  constructor(system: DevSystem) {
    this.system = system;
    this.origin = `http://127.0.0.1:${system.ports.server}`;
    this.webUrl = system.webUrl;
    this.container = system.databaseContainer;
  }

  call(method: string, path: string, options?: CallOptions): Promise<Reply> {
    return call(this.origin, method, path, options);
  }

  /** A session of an owner who is there, made by the helpers. */
  async owner(): Promise<string> {
    const id = query(
      this.container,
      `select a.user_id from rms.user_access a join rms.users u on u.id = a.user_id where a.is_owner
       order by (u.name = 'Ольга Соколова') desc, a.user_id limit 1`,
    );
    const system = systemAt(this.origin);
    const token = system && (await tokenFor(system, id));
    if (!token) throw new Error('There is no owner to act');
    return token;
  }

  /** An owner of the scenario's own, as the migration and the command make one. */
  async makeOwner(userId: string): Promise<void> {
    query(this.container, `update rms.user_access set is_owner = true where user_id = '${userId}'`);
    expect(this.count('rms.user_access', `user_id = '${userId}' and is_owner`)).toBe(1);
  }

  async addUser(changes: Partial<Person> = {}, token?: string): Promise<Person> {
    const person: Person = { id: randomUUID(), name: personName(), position: 'управляющий', phone: newPhone(), ...changes };
    const reply = await this.call('POST', '/api/users', { token: token ?? (await this.owner()), body: person });
    expect(reply.status, reply.text).toBe(201);
    return person;
  }

  async invite(userId: string, token?: string): Promise<Invitation> {
    const reply = await this.call('POST', `/api/users/${userId}/invitations`, { token: token ?? (await this.owner()), body: {} });
    expect(reply.status, reply.text).toBe(201);
    const { token: secret, expiresAt } = mappingOf(reply.body);
    return { token: String(secret), expiresAt: String(expiresAt) };
  }

  accept(token: string, password: string): Promise<Reply> {
    return this.call('POST', '/api/invitations/accept', { body: { token, password } });
  }

  look(token: string): Promise<Reply> {
    return this.call('POST', '/api/invitations/look', { body: { token } });
  }

  /** Added by the owner, invited, and the password chosen: the whole way of a new person. */
  async hire(changes: Partial<Person> = {}, password = PASSWORD): Promise<SignedPerson> {
    const person = await this.addUser(changes);
    const { token } = await this.invite(person.id);
    const reply = await this.accept(token, password);
    expect(reply.status, reply.text).toBe(200);
    return { ...person, password, token: tokenOfReply(reply) };
  }

  /** For who is hired and then works, whatever the work is: ticket 19 gives a person without a role nothing. */
  async hireOwner(changes: Partial<Person> = {}, password = PASSWORD): Promise<SignedPerson> {
    const person = await this.hire(changes, password);
    await this.makeOwner(person.id);
    return person;
  }

  signIn(phone: string, password: string, token?: string): Promise<Reply> {
    return this.call('POST', '/api/session', { body: { phone, password }, ...(token === undefined ? {} : { token }) });
  }

  session(token: string): Promise<Reply> {
    return this.call('GET', '/api/session', { token });
  }

  async users(token?: string): Promise<Readonly<Record<string, unknown>>[]> {
    const reply = await this.call('GET', '/api/users', { token: token ?? (await this.owner()) });
    expect(reply.status, reply.text).toBe(200);
    return parseObjects(JSON.stringify(mappingOf(reply.body)['users']));
  }

  async journal(token?: string): Promise<Readonly<Record<string, unknown>>[]> {
    const reply = await this.call('GET', '/api/audit-log', { token: token ?? (await this.owner()) });
    expect(reply.status, reply.text).toBe(200);
    return parseObjects(JSON.stringify(mappingOf(reply.body)['entries']));
  }

  /** The newest first. Only those that name this person somewhere. */
  async journalAbout(name: string): Promise<Readonly<Record<string, unknown>>[]> {
    return (await this.journal()).filter((entry) => JSON.stringify(entry).includes(JSON.stringify(name)));
  }

  count(table: string, where = 'true'): number {
    return Number(query(this.container, `select count(*) from ${table} where ${where}`));
  }

  sessionsOf({ id }: Pick<Person, 'id'>): number {
    return this.count('rms.user_sessions', `user_id = '${id}'`);
  }

  /** As if this much time had passed since the rows were written. */
  age(table: 'rms.user_sessions' | 'rms.user_invitations', userId: string, interval: string): void {
    query(this.container, `update ${table} set created_at = created_at - interval '${interval}', expires_at = expires_at - interval '${interval}' where user_id = '${userId}'`);
  }

  /** As if this much time had passed since the failures of the number. */
  ageFailures(phone: string, interval: string): void {
    query(this.container, `update rms.sign_in_failures set last_at = last_at - interval '${interval}', wait_until = wait_until - interval '${interval}' where phone = '${phone}'`);
  }
}
