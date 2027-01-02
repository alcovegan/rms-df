import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';

import { addQuestion } from '../question-route.ts';
import { unitSchema } from '../stock/stock-schemas.ts';
import type { ReadPreparations } from './preparation-reader.ts';
import { shownRecipeSchema } from './recipe-schema.ts';

const preparationsSchema = z
  .object({
    today: z.iso.date().describe('The day in the venue, by the clock of the database'),
    preparations: z.array(
      z.object({
        id: z.uuid(),
        name: z.string(),
        unit: unitSchema,
        recipes: z.array(shownRecipeSchema).describe('The first one that has begun is in force'),
      }),
    ),
  })
  .meta({ id: 'Preparations' });

export interface PreparationsRouteOptions {
  readonly readPreparations: ReadPreparations;
}

export const preparationsRoute: FastifyPluginAsync<PreparationsRouteOptions> = async (app, { readPreparations }) => {
  addQuestion(app, {
    url: '/api/preparations',
    summary: 'What the kitchen makes, with all recipes: earlier ones, the one in force and those that have not begun',
    access: { section: 'recipes', level: 'sees', place: 'group' },
    answer: preparationsSchema,
    read: () => readPreparations(),
  });
};
