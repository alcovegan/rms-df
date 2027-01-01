import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import { answerDatabaseFailure, RECORDING_ERRORS, apiErrorSchema } from '../api-errors.ts';
import { addQuestion } from '../question-route.ts';
import { CREATED, REFUSALS, REPEATED } from '../refusals.ts';
import { idSchema } from '../stock/document-body.ts';
import { requireOwner, type User, userOf } from './identify-user.ts';
import type { InvitationStore } from './invitation-store.ts';
import { correctedPersonSchema, invitationSchema, newPersonSchema, recordedPersonSchema, usersSchema } from './people-schemas.ts';
import type { PersonEditor } from './person-store.ts';
import type { ListedUser } from './user-store.ts';

export interface UsersRouteOptions {
  /** TEMPORARY, ticket 18, step C: all of `ListedUser`. */
  readonly readUsers: () => Promise<readonly (User & Partial<ListedUser>)[]>;
}

export const usersRoute: FastifyPluginAsyncZod<UsersRouteOptions> = async (app, { readUsers }) => {
  addQuestion(app, {
    url: '/api/users',
    summary: 'Everybody who works here, and whether they can sign in',
    access: { section: 'employees_and_roles', level: 'sees' },
    answer: usersSchema,
    read: async () => ({ users: [...(await readUsers())] }),
  });
};

export type PeopleRouteOptions = PersonEditor & Pick<InvitationStore, 'giveInvitation'>;

const DECIDES = { access: { section: 'employees_and_roles', level: 'decides' } } as const;
const ERRORS = { ...RECORDING_ERRORS, 403: apiErrorSchema } as const;

/** Until there are roles only an owner gets here: otherwise an assistant could make a link for the owner and sign in as them. */
export const peopleRoute: FastifyPluginAsyncZod<PeopleRouteOptions> = async (app, { addPerson, correctPerson, giveInvitation }) => {
  requireOwner(app);
  app.addHook('onRequest', async (_request, reply) => void reply.header('cache-control', 'no-store'));
  app.post(
    '/api/users',
    {
      config: DECIDES,
      schema: {
        summary: 'Adds a person. Safe to repeat with the same id',
        body: newPersonSchema,
        response: { [CREATED]: recordedPersonSchema, [REPEATED]: recordedPersonSchema, ...ERRORS },
      },
    },
    async (request, reply) => {
      const { id } = request.body;
      try {
        const outcome = await addPerson(request.body, userOf(request).id);
        if (outcome.state !== 'refused') return await reply.code(outcome.state === 'recorded' ? CREATED : REPEATED).send({ id });
        const { status, error } = REFUSALS[outcome.reason];
        return await reply.code(status).send({ error });
      } catch (error) {
        return answerDatabaseFailure(request, reply, error);
      }
    },
  );
  app.put(
    '/api/users/:id',
    {
      config: DECIDES,
      schema: {
        summary: 'Corrects a person. Changes nothing if it already is what is asked for',
        params: z.object({ id: idSchema }),
        body: correctedPersonSchema,
        response: { [REPEATED]: recordedPersonSchema, ...ERRORS },
      },
    },
    async (request, reply) => {
      const { id } = request.params;
      try {
        const outcome = await correctPerson({ id, ...request.body }, userOf(request).id);
        if (outcome.state !== 'refused') return await reply.send({ id });
        const { status, error } = REFUSALS[outcome.reason];
        return await reply.code(status).send({ error });
      } catch (error) {
        return answerDatabaseFailure(request, reply, error);
      }
    },
  );
  app.post(
    '/api/users/:id/invitations',
    {
      config: DECIDES,
      schema: {
        summary: 'Gives a link with which the person chooses a password. Earlier links of this person stop working',
        params: z.object({ id: idSchema }),
        body: z.object({}),
        response: { [CREATED]: invitationSchema, ...ERRORS },
      },
    },
    async (request, reply) => {
      try {
        const outcome = await giveInvitation(request.params.id, userOf(request).id);
        if (outcome.state === 'given') return await reply.code(CREATED).send({ token: outcome.token, expiresAt: outcome.expiresAt });
        const { status, error } = REFUSALS[outcome.reason];
        return await reply.code(status).send({ error });
      } catch (error) {
        return answerDatabaseFailure(request, reply, error);
      }
    },
  );
};
