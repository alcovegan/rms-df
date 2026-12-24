import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';

import { answerDatabaseFailure, type ApiError } from '../api-errors.ts';

export const USER_HEADER = 'x-rms-user';

export interface User {
  readonly id: string;
  readonly name: string;
  readonly position: string;
}

export type FindUser = (id: string) => Promise<User | undefined>;

const identified = new WeakMap<FastifyRequest, User>();

/**
 * The only place that turns a request into a person. There is no login yet: a person picks themself on the page, and the
 * page puts the id into a header. The login will replace this function and nothing else.
 *
 * Every route that is added to `app` afterwards answers only to a known person.
 */
export function requireUser(app: FastifyInstance, findUser: FindUser): void {
  app.addHook('onRequest', async (request, reply) => {
    const id = z.uuid().safeParse(request.headers[USER_HEADER]);
    let user: User | undefined;
    try {
      user = id.success ? await findUser(id.data) : undefined;
    } catch (error) {
      return answerDatabaseFailure(request, reply, error);
    }
    if (!user) return reply.code(401).send({ error: 'user_unknown' } satisfies ApiError);
    identified.set(request, user);
  });
}

/** Who has sent the request. Only for routes behind `requireUser`. */
export function userOf(request: FastifyRequest): User {
  const user = identified.get(request);
  if (!user) throw new Error(`${request.method} ${request.url} does not require a user`);
  return user;
}
