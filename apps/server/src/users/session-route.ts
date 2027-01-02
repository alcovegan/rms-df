import type { FastifyReply, FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import { answerDatabaseFailure, apiErrorSchema } from '../api-errors.ts';
import type { InvitationStore } from './invitation-store.ts';
import { BUSY_RETRY_SECONDS, TooBusyError } from './password-queue.ts';
import { acceptanceSchema, invitedSchema, lookSchema, signedInSchema, signInSchema, waitSchema } from './people-schemas.ts';
import { endedSessionCookie, readSessionCookie, sessionCookie } from './session-cookie.ts';
import type { SignedInUser } from './identify-user.ts';
import type { SessionStore } from './session-store.ts';
import { describeAccess } from './stored-role.ts';

export interface SessionRouteOptions extends SessionStore, Pick<InvitationStore, 'lookAtInvitation' | 'acceptInvitation'> {
  /** People reach this installation over HTTPS. */
  readonly isSecure: boolean;
}

/** They tell only about whoever asks, and a person without a session has to get here. */
const OPEN = { access: { section: 'employees_and_roles', level: 'sees', place: 'none' }, isOpen: true } as const;
/** The longest password takes less. Everybody may send something here, and it waits in the memory until its turn. */
const MOST_BYTES = 8 * 1024;
const GONE = 410;
const TOO_MANY = 429;

function answerWait(reply: FastifyReply, retryAfterSeconds: number): FastifyReply {
  return reply.code(TOO_MANY).header('retry-after', String(retryAfterSeconds)).send({ error: 'too_many_attempts', retryAfterSeconds });
}

/** With everything that the page decides by. */
function describeUser(user: SignedInUser) {
  return { ...user, access: describeAccess(user) };
}

/** Signing in and out, and choosing a password with a link. All of it works without a session. */
export const sessionRoute: FastifyPluginAsyncZod<SessionRouteOptions> = async (app, options) => {
  const { findSession, signIn, endSession, lookAtInvitation, acceptInvitation, isSecure } = options;
  const earlierSessionOf = (request: FastifyRequest) => readSessionCookie(request.headers.cookie);
  app.addHook('onRequest', async (_request, reply) => void reply.header('cache-control', 'no-store'));

  app.post(
    '/api/session',
    {
      config: OPEN,
      bodyLimit: MOST_BYTES,
      schema: {
        summary: 'Signs in for 30 days. The session of this browser so far ends',
        body: signInSchema,
        response: { 200: signedInSchema, 400: apiErrorSchema, 401: apiErrorSchema, [TOO_MANY]: waitSchema, 503: apiErrorSchema },
      },
    },
    async (request, reply) => {
      try {
        const outcome = await signIn({ ...request.body, earlierSession: earlierSessionOf(request) });
        if (outcome.state === 'signed_in') return await reply.header('set-cookie', sessionCookie(outcome.token, { isSecure })).send({ user: describeUser(outcome.user) });
        if (outcome.reason === 'too_many_attempts') return await answerWait(reply, outcome.retryAfterSeconds);
        return await reply.code(401).send({ error: outcome.reason });
      } catch (error) {
        return answerDatabaseFailure(request, reply, error);
      }
    },
  );

  app.get(
    '/api/session',
    {
      config: OPEN,
      schema: { summary: 'Who is signed in', response: { 200: signedInSchema, 401: apiErrorSchema, 503: apiErrorSchema } },
    },
    async (request, reply) => {
      const token = earlierSessionOf(request);
      try {
        const user = token === undefined ? undefined : await findSession(token);
        // A cookie that is over stays where it is: in another tab somebody may have just got a new one.
        return user ? { user: describeUser(user) } : await reply.code(401).send({ error: 'user_unknown' });
      } catch (error) {
        return answerDatabaseFailure(request, reply, error);
      }
    },
  );

  app.delete(
    '/api/session',
    { config: OPEN, schema: { summary: 'Signs out. Does nothing without a session', response: { 204: z.null(), 503: apiErrorSchema } } },
    async (request, reply) => {
      const token = earlierSessionOf(request);
      try {
        if (token !== undefined) await endSession(token);
        return await reply.code(204).header('set-cookie', endedSessionCookie({ isSecure })).send(null);
      } catch (error) {
        return answerDatabaseFailure(request, reply, error);
      }
    },
  );

  app.post(
    '/api/invitations/look',
    {
      config: OPEN,
      bodyLimit: MOST_BYTES,
      schema: { summary: 'Whom a link is for', body: lookSchema, response: { 200: invitedSchema, 400: apiErrorSchema, [GONE]: apiErrorSchema, 503: apiErrorSchema } },
    },
    async (request, reply) => {
      try {
        const person = await lookAtInvitation(request.body.token);
        return person ?? (await reply.code(GONE).send({ error: 'invitation_over' }));
      } catch (error) {
        return answerDatabaseFailure(request, reply, error);
      }
    },
  );

  app.post(
    '/api/invitations/accept',
    {
      config: OPEN,
      bodyLimit: MOST_BYTES,
      schema: {
        summary: 'Sets the password, ends all sessions of the person and signs this browser in',
        body: acceptanceSchema,
        response: { 200: signedInSchema, 400: apiErrorSchema, [GONE]: apiErrorSchema, [TOO_MANY]: waitSchema, 503: apiErrorSchema },
      },
    },
    async (request, reply) => {
      try {
        const signedIn = await acceptInvitation({ ...request.body, earlierSession: earlierSessionOf(request) });
        if (!signedIn) return await reply.code(GONE).send({ error: 'invitation_over' });
        return await reply.header('set-cookie', sessionCookie(signedIn.token, { isSecure })).send({ user: describeUser(signedIn.user) });
      } catch (error) {
        if (error instanceof TooBusyError) return answerWait(reply, BUSY_RETRY_SECONDS);
        return answerDatabaseFailure(request, reply, error);
      }
    },
  );
};
