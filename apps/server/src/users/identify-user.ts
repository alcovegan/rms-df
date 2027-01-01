import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';

import { answerDatabaseFailure, type ApiError } from '../api-errors.ts';
import { readSessionCookie } from './session-cookie.ts';

/** For whom the page believes to act. It proves nothing: whoever is signed in says the cookie. */
export const USER_HEADER = 'x-rms-user';

declare module 'fastify' {
  interface FastifyContextConfig {
    /** Works without signing in. Every other route is closed, also one that somebody adds later. */
    readonly isOpen?: true;
  }
}

export interface SignedInUser {
  readonly id: string;
  readonly name: string;
  readonly position: string;
  /** As `readPhone` of the domain writes it. */
  readonly phone: string | null;
  readonly isOwner: boolean;
}

export type FindSession = (token: string) => Promise<SignedInUser | undefined>;

const identified = new WeakMap<FastifyRequest, SignedInUser>();

function refuse(reply: FastifyReply, status: 401 | 403, error: ApiError['error']): FastifyReply {
  return reply.code(status).header('cache-control', 'no-store').send({ error } satisfies ApiError);
}

/**
 * The only place that turns a request into a person, for the whole server and before anything else of the request is looked at:
 * without a session nobody gets any further, except to a route that says so. Call it before the first route. Without
 * `findSession` nobody can be signed in, and everything else is closed.
 */
export function identifyUsers(app: Pick<FastifyInstance, 'addHook'>, findSession: FindSession | undefined): void {
  app.addHook('onRequest', async (request, reply) => {
    if (request.is404 || request.routeOptions.config.isOpen) return;
    const token = readSessionCookie(request.headers.cookie);
    try {
      const user = token === undefined ? undefined : await findSession?.(token);
      if (!user) return refuse(reply, 401, 'user_unknown');
      const named = request.headers[USER_HEADER];
      if (named !== undefined && String(named).toLowerCase() !== user.id) return refuse(reply, 401, 'user_changed');
      identified.set(request, user);
    } catch (error) {
      return answerDatabaseFailure(request, reply, error);
    }
  });
}

/** Every route that is added to `app` afterwards answers only to an owner. */
export function requireOwner(app: FastifyInstance): void {
  app.addHook('onRequest', async (request, reply) => {
    if (!userOf(request).isOwner) return refuse(reply, 403, 'owner_only');
  });
}

/** Who has sent the request. Only for routes that are not open. */
export function userOf(request: FastifyRequest): SignedInUser {
  const user = identified.get(request);
  if (!user) throw new Error(`${request.method} ${request.url} does not know its user`);
  return user;
}
