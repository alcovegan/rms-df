import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';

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

export interface User {
  readonly id: string;
  readonly name: string;
  readonly position: string;
}

export interface SignedInUser extends User {
  /** As `readPhone` of the domain writes it. */
  readonly phone: string | null;
  readonly isOwner: boolean;
}

export type FindUser = (id: string) => Promise<User | undefined>;
export type FindSession = (token: string) => Promise<SignedInUser | undefined>;

export interface IdentityOptions {
  readonly findSession?: FindSession | undefined;
  /** TEMPORARY, until signing in is demanded (ticket 18, step C): goes together with `findNamedUser`. */
  readonly findUser?: FindUser | undefined;
}

/** TEMPORARY, ticket 18, step C: `named` goes, and with it the difference. */
type Identity = { readonly by: 'session'; readonly user: SignedInUser } | { readonly by: 'named'; readonly user: User };

const identified = new WeakMap<FastifyRequest, Identity>();

function refuse(reply: FastifyReply, status: 401 | 403, error: ApiError['error']): FastifyReply {
  return reply.code(status).header('cache-control', 'no-store').send({ error } satisfies ApiError);
}

/**
 * TEMPORARY, until signing in is demanded (ticket 18, step C): without a session everybody may read, and whoever records
 * something says in the header who they are. Returns whether the request may go on.
 */
async function findNamedUser(request: FastifyRequest, findUser: FindUser | undefined): Promise<boolean> {
  if (!findUser || request.method === 'GET' || request.method === 'HEAD') return true;
  const id = z.uuid().safeParse(request.headers[USER_HEADER]);
  const user = id.success ? await findUser(id.data) : undefined;
  if (user) identified.set(request, { by: 'named', user });
  return user !== undefined;
}

/**
 * The only place that turns a request into a person, for the whole server and before anything else of the request is looked at.
 * Call it before the first route.
 */
export function identifyUsers(app: Pick<FastifyInstance, 'addHook'>, { findSession, findUser }: IdentityOptions): void {
  app.addHook('onRequest', async (request, reply) => {
    if (request.is404 || request.routeOptions.config.isOpen) return;
    const token = readSessionCookie(request.headers.cookie);
    try {
      if (!findSession || token === undefined) {
        // Step C: nobody gets further than this without a session.
        if (!(await findNamedUser(request, findUser))) return refuse(reply, 401, 'user_unknown');
        return;
      }
      const user = await findSession(token);
      if (!user) return refuse(reply, 401, 'user_unknown');
      const named = request.headers[USER_HEADER];
      if (named !== undefined && String(named).toLowerCase() !== user.id) return refuse(reply, 401, 'user_changed');
      identified.set(request, { by: 'session', user });
    } catch (error) {
      return answerDatabaseFailure(request, reply, error);
    }
  });
}

/** Every route that is added to `app` afterwards answers only to an owner. */
export function requireOwner(app: FastifyInstance): void {
  app.addHook('onRequest', async (request, reply) => {
    const identity = identified.get(request);
    // Also nobody who has only named themselves: they could make a link for the owner and sign in as them.
    if (identity?.by !== 'session') return refuse(reply, 401, 'user_unknown');
    if (!identity.user.isOwner) return refuse(reply, 403, 'owner_only');
  });
}

/** Who has sent the request. Only for routes that are not open. */
export function userOf(request: FastifyRequest): User {
  const identity = identified.get(request);
  if (!identity) throw new Error(`${request.method} ${request.url} does not know its user`);
  return identity.user;
}
