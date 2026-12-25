import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import { answerDatabaseFailure, RECORDING_ERRORS } from '../api-errors.ts';
import { CREATED, REFUSALS, REPEATED } from '../refusals.ts';
import { type FindUser, requireUser, userOf } from '../users/identify-user.ts';
import { recipeSchema, toRecipe } from './recipe-body.ts';
import type { RecordRecipe } from './recipe-store.ts';

const recordedRecipeSchema = z.object({ id: z.uuid() }).meta({ id: 'RecordedRecipe' });

export interface RecipesRouteOptions {
  readonly findUser: FindUser;
  readonly recordRecipe: RecordRecipe;
}

export const recipesRoute: FastifyPluginAsyncZod<RecipesRouteOptions> = async (app, { findUser, recordRecipe }) => {
  requireUser(app, findUser);
  app.post(
    '/api/recipes',
    {
      config: { access: { section: 'recipes', level: 'decides' } },
      schema: {
        summary: 'Records a recipe that is valid from a day on. Safe to repeat with the same id',
        body: recipeSchema,
        response: { [CREATED]: recordedRecipeSchema, [REPEATED]: recordedRecipeSchema, ...RECORDING_ERRORS },
      },
    },
    async (request, reply) => {
      try {
        const outcome = await recordRecipe(toRecipe(request.body, userOf(request).id));
        if (outcome.state === 'refused') {
          const { status, error } = REFUSALS[outcome.reason];
          return await reply.code(status).send({ error });
        }
        return await reply.code(outcome.state === 'recorded' ? CREATED : REPEATED).send({ id: request.body.id });
      } catch (error) {
        return answerDatabaseFailure(request, reply, error);
      }
    },
  );
};
