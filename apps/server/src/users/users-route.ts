import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import { answerDatabaseFailure, RECORDING_ERRORS } from '../api-errors.ts';
import { addQuestion } from '../question-route.ts';
import { CREATED, REFUSALS, REPEATED } from '../refusals.ts';
import { idSchema } from '../stock/document-body.ts';
import { userOf, viewOf } from './identify-user.ts';
import type { InvitationStore } from './invitation-store.ts';
import { correctedPersonSchema, invitationSchema, newPersonSchema, recordedPersonSchema, usersSchema } from './people-schemas.ts';
import type { PersonEditor } from './person-store.ts';
import type { ReadUsers } from './user-reader.ts';

export interface UsersRouteOptions {
  readonly readUsers: ReadUsers;
}

export const usersRoute: FastifyPluginAsyncZod<UsersRouteOptions> = async (app, { readUsers }) => {
  addQuestion(app, {
    url: '/api/users',
    summary: 'Everybody who works in a venue of the person, and for an owner everybody, with their roles and whether they can sign in',
    access: { section: 'employees_and_roles', level: 'sees', place: 'venues' },
    answer: usersSchema,
    read: async (request) => ({ users: await readUsers(viewOf(request)) }),
  });
};

export type PeopleRouteOptions = PersonEditor & Pick<InvitationStore, 'giveInvitation'>;

/** Until ticket 21 managers give no roles and links: with one for the owner they could sign in as them. */
const ONLY_OWNER = { access: { section: 'employees_and_roles', level: 'decides', place: 'group' }, isOwnerOnly: true } as const;

/** Adding and correcting people, with their roles, and giving them links. */
export const peopleRoute: FastifyPluginAsyncZod<PeopleRouteOptions> = async (app, { addPerson, correctPerson, giveInvitation }) => {
  app.addHook('onRequest', async (_request, reply) => void reply.header('cache-control', 'no-store'));
  app.post(
    '/api/users',
    {
      config: ONLY_OWNER,
      schema: {
        summary: 'Adds a person. Safe to repeat with the same id',
        body: newPersonSchema,
        response: { [CREATED]: recordedPersonSchema, [REPEATED]: recordedPersonSchema, ...RECORDING_ERRORS },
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
      config: ONLY_OWNER,
      schema: {
        summary: 'Corrects a person. Changes nothing if it already is what is asked for',
        params: z.object({ id: idSchema }),
        body: correctedPersonSchema,
        response: { [REPEATED]: recordedPersonSchema, ...RECORDING_ERRORS },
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
      config: ONLY_OWNER,
      schema: {
        summary: 'Gives a link with which the person chooses a password. Earlier links of this person stop working',
        params: z.object({ id: idSchema }),
        body: z.object({}),
        response: { [CREATED]: invitationSchema, ...RECORDING_ERRORS },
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
