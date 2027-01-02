import { type AccessDeclaration, type Grant, type GroupSection, levelOf, mayDo, reaches, type Scope } from '@rms/domain';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';

import type { RouteAccess } from '../access-declaration.ts';
import { answerDatabaseFailure, type ApiError } from '../api-errors.ts';
import { readSessionCookie } from './session-cookie.ts';
import { grantOf, type PersonWithRole, type Reader } from './stored-role.ts';

/** For whom the page believes to act. It proves nothing: whoever is signed in says the cookie. */
export const USER_HEADER = 'x-rms-user';

declare module 'fastify' {
  interface FastifyContextConfig {
    /** Works without signing in. Every other route is closed, also one that somebody adds later. */
    readonly isOpen?: true;
    /** Answers only to an owner, whatever anybody's role allows. */
    readonly isOwnerOnly?: true;
  }
}

export interface SignedInUser extends PersonWithRole {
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

/** Which venues it is about is not asked here: what is not in the scope does not exist for the person, and only the handler knows that. */
function isAllowed(grant: Grant | undefined, { or = [], place, ...declared }: RouteAccess): boolean {
  if (place === 'none') return true;
  if (!grant) return false;
  return [declared, ...or].some(({ section, level }: AccessDeclaration) => {
    if (section === 'system') return false;
    // What is common is seen by everybody who has the section. Whoever changes it changes it for all venues.
    return place === 'group' && level !== 'sees' ? mayDo(grant, { section, level, place: null }) : reaches(levelOf(grant.role, section), level);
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
      if (!isAllowed(grantOf(user), config.access)) return refuse(reply, 403, 'not_allowed');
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

/** Who has sent the request. Only for routes that are not open. */
export function userOf(request: FastifyRequest): SignedInUser {
  const user = identified.get(request);
  if (!user) throw new Error(`${request.method} ${request.url} does not know its user`);
  return user;
}

function grantOfRequest(request: FastifyRequest): Grant {
  const grant = grantOf(userOf(request));
  if (!grant) throw new Error(`${request.method} ${request.url} asks for the scope of somebody without a role`);
  return grant;
}

/** For which venues a request may be answered. Every route with `place: 'venues'` has to ask for it and to hand it on. */
export function scopeOf(request: FastifyRequest): Scope {
  const { scope } = grantOfRequest(request);
  scoped.add(request);
  return scope;
}

/** Whether the person sees another section than the one of the address: parts of an answer belong to it. */
export function sees(request: FastifyRequest, section: GroupSection): boolean {
  return reaches(levelOf(grantOfRequest(request).role, section), 'sees');
}

/** Everything about the person that decides what an answer has in it. */
export interface View extends Reader {
  readonly sees: (section: GroupSection) => boolean;
}

/** Like `scopeOf`, for an answer whose parts belong to several sections. */
export function viewOf(request: FastifyRequest): View {
  const { id: userId, isOwner } = userOf(request);
  return { userId, isOwner, scope: scopeOf(request), sees: (section) => sees(request, section) };
}
