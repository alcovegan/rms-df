import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';

import { answerDatabaseFailure, RECORDING_ERRORS } from '../api-errors.ts';
import { CREATED, REFUSALS, REPEATED } from '../refusals.ts';
import { type FindUser, requireUser, userOf } from '../users/identify-user.ts';
import type { RecordCooking } from './cooking-store.ts';
import { cookingSchema, toCooking } from './document-body.ts';
import { cookedSchema, cookingRefusalSchema } from './stock-schemas.ts';

const CONFLICT = 409;

export interface CookingRouteOptions {
  readonly findUser: FindUser;
  readonly recordCooking: RecordCooking;
}

export const cookingRoute: FastifyPluginAsyncZod<CookingRouteOptions> = async (app, { findUser, recordCooking }) => {
  requireUser(app, findUser);
  app.post(
    '/api/cookings',
    {
      config: { access: { section: 'stock', level: 'decides' } },
      schema: {
        summary: 'Records what the kitchen has made: takes the ingredients of the recipe. Safe to repeat with the same id',
        body: cookingSchema,
        response: { [CREATED]: cookedSchema, [REPEATED]: cookedSchema, ...RECORDING_ERRORS, [CONFLICT]: cookingRefusalSchema },
      },
    },
    async (request, reply) => {
      const { id } = request.body;
      try {
        const outcome = await recordCooking({ id, ...toCooking(request.body, userOf(request).id) });
        if (outcome.state === 'refused') {
          const { status, error } = REFUSALS[outcome.reason];
          if (status !== CONFLICT) return await reply.code(status).send({ error });
          return await reply.code(CONFLICT).send({ error, ...(outcome.shortages && { shortages: [...outcome.shortages] }) });
        }
        const { cost, items } = outcome;
        return await reply.code(outcome.state === 'recorded' ? CREATED : REPEATED).send({ id, cost: cost.toString(), items: [...items] });
      } catch (error) {
        return answerDatabaseFailure(request, reply, error);
      }
    },
  );
};
