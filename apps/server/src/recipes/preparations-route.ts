import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';

import { STOCK_ITEM_KINDS } from '../database/schema.ts';
import { addQuestion } from '../question-route.ts';
import { exactNumberSchema, unitSchema } from '../stock/stock-schemas.ts';
import type { ReadPreparations } from './preparation-reader.ts';

const shownRecipeSchema = z
  .object({
    id: z.uuid(),
    validFrom: z.iso.date(),
    output: exactNumberSchema.describe('How much comes out'),
    ingredients: z.array(
      z.object({
        stockItemId: z.uuid(),
        name: z.string(),
        unit: unitSchema,
        kind: z.enum(STOCK_ITEM_KINDS),
        quantity: exactNumberSchema.describe('How much is taken'),
      }),
    ),
    userName: z.string(),
    recordedAt: z.iso.datetime(),
  })
  .meta({ id: 'Recipe' });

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
    access: { section: 'recipes', level: 'sees' },
    answer: preparationsSchema,
    read: readPreparations,
  });
};
