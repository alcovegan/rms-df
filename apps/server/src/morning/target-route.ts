import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import { answerDatabaseFailure, RECORDING_ERRORS } from '../api-errors.ts';
import { CREATED, REFUSALS, REPEATED } from '../refusals.ts';
import { exactNumberSchema } from '../stock/stock-schemas.ts';
import { type FindUser, requireUser, userOf } from '../users/identify-user.ts';
import { foodCostTargetSchema, toTarget } from './target-body.ts';
import type { RecordTarget } from './target-store.ts';

const recordedSchema = z
  .object({
    id: z.uuid(),
    venueId: z.uuid(),
    percent: exactNumberSchema,
    validFrom: z.iso.date().describe('The day before the recording. Of two with one first day the later recorded one counts'),
  })
  .meta({ id: 'FoodCostTarget' });

export interface TargetRouteOptions {
  readonly findUser: FindUser;
  readonly recordTarget: RecordTarget;
}

export const targetRoute: FastifyPluginAsyncZod<TargetRouteOptions> = async (app, { findUser, recordTarget }) => {
  requireUser(app, findUser);
  app.post(
    '/api/food-cost-targets',
    {
      config: { access: { section: 'group_structure', level: 'decides' } },
      schema: {
        summary: 'Sets the food cost target of a venue from yesterday on. Safe to repeat with the same id',
        body: foodCostTargetSchema,
        response: { [CREATED]: recordedSchema, [REPEATED]: recordedSchema, ...RECORDING_ERRORS },
      },
    },
    async (request, reply) => {
      try {
        const outcome = await recordTarget(toTarget(request.body, userOf(request).id));
        if (outcome.state === 'refused') {
          const { status, error } = REFUSALS[outcome.reason];
          return await reply.code(status).send({ error });
        }
        return await reply.code(outcome.state === 'recorded' ? CREATED : REPEATED).send(outcome.target);
      } catch (error) {
        return answerDatabaseFailure(request, reply, error);
      }
    },
  );
};
