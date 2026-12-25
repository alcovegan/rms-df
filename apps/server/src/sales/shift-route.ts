import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import { answerDatabaseFailure, apiErrorSchema } from '../api-errors.ts';
import { STOCK_ITEM_KINDS } from '../database/schema.ts';
import { idSchema } from '../stock/document-body.ts';
import { exactNumberSchema, unitSchema } from '../stock/stock-schemas.ts';
import { shiftSchema } from '../till/shifts-route.ts';
import { costingSchema } from './costing-schema.ts';
import type { ShiftReader } from './shift-reader.ts';

const costSchema = exactNumberSchema.nullable().describe('Roubles, exact. Null if it is not known, and never 0 instead');

const detailsSchema = shiftSchema
  .extend({
    costing: costingSchema,
    pointOfSale: z.object({ name: z.string(), warehouseName: z.string() }).nullable().describe('Null if RMS does not know it: then nothing is taken'),
    dishes: z
      .array(
        z.object({
          dishCode: z.string().nullable(),
          dishName: z.string().nullable().describe('As the till calls it'),
          dish: z.object({ id: z.uuid(), name: z.string() }).nullable().describe('Of the brand menu'),
          quantity: exactNumberSchema.describe('Portions'),
          sum: exactNumberSchema,
          cost: costSchema,
          foodCost: exactNumberSchema.nullable(),
          problem: z.enum(['unmatched', 'no_recipe', 'no_warehouse', 'no_price_yet']).nullable().describe('Why the cost is not known'),
          missing: z
            .array(z.object({ stockItemId: z.uuid(), name: z.string() }))
            .optional()
            .describe('Always there. Ingredients that had no price yet when a part of the portions was sold, by name. Empty for any other problem'),
        }),
      )
      .describe('One for every code and name, the largest sum first'),
    taken: z
      .array(
        z.object({
          stockItemId: z.uuid(),
          name: z.string(),
          unit: unitSchema,
          kind: z.enum(STOCK_ITEM_KINDS),
          quantity: exactNumberSchema,
          cost: exactNumberSchema,
        }),
      )
      .describe('What was taken from the stock, by name'),
    versions: z
      .array(z.object({ version: z.int(), loadedAt: z.iso.datetime(), receiptCount: z.int().min(0), total: exactNumberSchema }))
      .describe('The newest first. More than one: the till has corrected the shift'),
  })
  .meta({ id: 'ShiftDetails' });

export const shiftRoute: FastifyPluginAsyncZod<Pick<ShiftReader, 'readShift'>> = async (app, { readShift }) => {
  app.get(
    '/api/shifts/:id',
    {
      config: { access: { section: 'sales_and_shifts', level: 'sees' } },
      schema: {
        summary: 'One shift: what it has sold, what that costs and what it has taken from the stock',
        params: z.object({ id: idSchema }),
        response: { 200: detailsSchema, 400: apiErrorSchema, 404: apiErrorSchema, 503: apiErrorSchema },
      },
    },
    async (request, reply) => {
      reply.header('cache-control', 'no-store');
      try {
        return (await readShift(request.params.id)) ?? (await reply.code(404).send({ error: 'not_found' }));
      } catch (error) {
        return answerDatabaseFailure(request, reply, error);
      }
    },
  );
};
