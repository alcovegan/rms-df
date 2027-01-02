import { type AccessDeclaration, type AccessLevel, type Grant, type GroupSection, levelAt, levelOf, reaches, type Scope, scopeWhere, unionOf } from '@rms/domain';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';

import type { RouteAccess } from '../access-declaration.ts';
import { answerDatabaseFailure, type ApiError } from '../api-errors.ts';
import { readSessionCookie } from './session-cookie.ts';
import { grantsOf, type PersonWithRoles, type Reader } from './stored-role.ts';

/** For whom the page believes to act. It proves nothing: whoever is signed in says the cookie. */
export const USER_HEADER = 'x-rms-user';

declare module 'fastify' {
  interface FastifyContextConfig {
    /** Works without signing in. Every other route is closed, also one that somebody adds later. */
    readonly isOpen?: true;
    /** Answers only to an owner, whatever anybody's roles allow. */
    readonly isOwnerOnly?: true;
  }
}

export interface SignedInUser extends PersonWithRoles {
  readonly id: string;
  readonly name: string;
  readonly position: string;
  /** As `readPhone` of the domain writes it. */
  readonly phone: string | null;
}

/** Tells also what they may do: nothing of that is kept from one request to the next. */
export type FindSession = (token: string) => Promise<SignedInUser | undefined>;

const identified = new WeakMap<FastifyRequest, SignedInUser>();
/** Requests whose handler has asked for which venues it may answer. */
const scoped = new WeakSet<FastifyRequest>();

const FIRST_REFUSAL = 400;

function refuse(reply: FastifyReply, status: 401 | 403, error: ApiError['error']): FastifyReply {
  return reply.code(status).header('cache-control', 'no-store').send({ error } satisfies ApiError);
}

/** Somewhere, also if that is a city in which no venue stands yet. Where it is only matters for what belongs to a venue. */
function reachesSomewhere(grants: readonly Grant[], { section, level }: { readonly section: GroupSection; readonly level: AccessLevel }): boolean {
  return grants.some(({ role }) => reaches(levelOf(role, section), level));
}

/** Which venues it is about is not asked here: what is not in the scope does not exist for the person, and only the handler knows that. */
function isAllowed(grants: readonly Grant[], { or = [], place, ...declared }: RouteAccess): boolean {
  if (place === 'none') return true;
  return [declared, ...or].some(({ section, level }: AccessDeclaration) => {
    if (section === 'system') return false;
    // What is common is seen by everybody who has the section. Whoever changes it changes it for all venues, so one and the same
    // role has to allow it and to work for the whole group.
    return place === 'group' && level !== 'sees' ? reaches(levelAt(grants, section, null), level) : reachesSomewhere(grants, { section, level });
  });
}

/**
 * The only place that turns a request into a person and decides whether they may make it, for the whole server and before anything
 * else of the request is looked at: without a session nobody gets any further, except to a route that says so. Call it before
 * the first route. Without `findSession` nobody can be signed in, and everything else is closed.
 */
export function identifyUsers(app: Pick<FastifyInstance, 'addHook'>, findSession: FindSession | undefined): void {
  app.addHook('onRequest', async (request, reply) => {
    const { config } = request.routeOptions;
    if (request.is404 || config.isOpen) return;
    const token = readSessionCookie(request.headers.cookie);
    try {
      const user = token === undefined ? undefined : await findSession?.(token);
      if (!user) return refuse(reply, 401, 'user_unknown');
      const named = request.headers[USER_HEADER];
      if (named !== undefined && String(named).toLowerCase() !== user.id) return refuse(reply, 401, 'user_changed');
      if (config.isOwnerOnly && !user.isOwner) return refuse(reply, 403, 'owner_only');
      if (!isAllowed(grantsOf(user), config.access)) return refuse(reply, 403, 'not_allowed');
      identified.set(request, user);
    } catch (error) {
      return answerDatabaseFailure(request, reply, error);
    }
  });

  // Whoever forgets about the scope would show the whole group to everybody. The types catch that first, this catches the rest.
  app.addHook('onSend', async (request, reply) => {
    const isForgotten = reply.statusCode < FIRST_REFUSAL && !request.is404 && request.routeOptions.config.access.place === 'venues' && !scoped.has(request);
    if (isForgotten) throw new Error(`${request.method} ${request.routeOptions.url} answers without having asked for the scope`);
  });
}

function personOf(request: FastifyRequest): SignedInUser {
  const user = identified.get(request);
  if (!user) throw new Error(`${request.method} ${request.url} does not know its user`);
  return user;
}

/** Who has sent the request. Only for routes that are not open. What they may do is asked with the functions below, never of their roles. */
export function userOf(request: FastifyRequest): Pick<SignedInUser, 'id'> {
  return personOf(request);
}

/** The person, and what decides place by place what an answer about venues has in it. */
export interface View extends Reader {
  /** Where they may do what the address declares. Nothing outside of it is found. */
  readonly scope: Scope;
  /**
   * Where they see this section, for a part of an answer that belongs to another one than the address. It may be larger than `scope`:
   * another role gives it. So what was not already looked up in `scope` has to be in both, see `overlapOf`.
   */
  readonly seenIn: (section: GroupSection) => Scope;
  /** `place`: a venue, or null for what belongs to none. */
  readonly levelAt: (section: GroupSection, place: string | null) => AccessLevel;
}

/** For an answer whose parts belong to several sections. Whether the person sees one of them «somewhere» it does not tell: their roles do not mix. */
export function viewOf(request: FastifyRequest): View {
  const person = personOf(request);
  const grants = grantsOf(person);
  const { section: declared, level: needed, or = [] } = request.routeOptions.config.access;
  const scopes = [{ section: declared, level: needed }, ...or].flatMap(({ section, level }) => (section === 'system' ? [] : [scopeWhere(grants, section, level)]));
  scoped.add(request);
  return {
    userId: person.id,
    isOwner: person.isOwner,
    scope: unionOf(scopes),
    seenIn: (section) => scopeWhere(grants, section, 'sees'),
    levelAt: (section, place) => levelAt(grants, section, place),
  };
}

/**
 * For which venues a request may be answered: where the person reaches the section and the level that the address declares. Every
 * route with `place: 'venues'` has to ask for it, or for the whole view, and to hand it on.
 */
export function scopeOf(request: FastifyRequest): Scope {
  return viewOf(request).scope;
}

/** A request to an address with this place. An ordinary one does not say it, so it is none of these to the compiler. */
export type RequestAbout<Place extends RouteAccess['place']> = FastifyRequest & { readonly routeOptions: { readonly config: { readonly access: { readonly place: Place } } } };

export function isAbout<Place extends RouteAccess['place']>(request: FastifyRequest, place: Place): request is RequestAbout<Place> {
  return request.routeOptions.config.access.place === place;
}

/**
 * Whether the person sees another section than the one of the address. Only for what the whole group has in common: an address with
 * data of venues cannot ask this, there it would mix the level of one role with the place of another.
 */
export function seesCommon(request: RequestAbout<'group'>, section: GroupSection): boolean {
  return reachesSomewhere(grantsOf(personOf(request)), { section, level: 'sees' });
}
