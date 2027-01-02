import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import { answerDatabaseFailure, READING_ERRORS } from '../api-errors.ts';
import { STOCK_ITEM_KINDS } from '../database/schema.ts';
import { idSchema } from '../stock/document-body.ts';
import { exactNumberSchema, unitSchema } from '../stock/stock-schemas.ts';
import { shiftSchema } from '../till/shifts-route.ts';
import { scopeOf, sees } from '../users/identify-user.ts';
import { costingSchema } from './costing-schema.ts';
import { DISH_PROBLEMS, withoutCosts } from './shift-details.ts';
import type { ShiftReader } from './shift-reader.ts';

const costSchema = exactNumberSchema.nullable().describe('Roubles, exact. Null if it is not known, and never 0 instead');

export const soldDishSchema = z.object({
  dishCode: z.string().nullable(),
  dishName: z.string().nullable().describe('As the till calls it'),
  dish: z.object({ id: z.uuid(), name: z.string() }).nullable().describe('Of the brand menu'),
  quantity: exactNumberSchema.describe('Portions'),
  sum: exactNumberSchema,
  cost: costSchema,
  foodCost: exactNumberSchema.nullable(),
  problem: z.enum(DISH_PROBLEMS).nullable().describe('Why the cost is not known'),
  missing: z
    .array(z.object({ stockItemId: z.uuid(), name: z.string() }))
    .optional()
    .describe('Always there. Ingredients that had no price yet when a part of the portions was sold, by name. Empty for any other problem'),
});

export const takenItemSchema = z.object({
  stockItemId: z.uuid(),
  name: z.string(),
  unit: unitSchema,
  kind: z.enum(STOCK_ITEM_KINDS),
  quantity: exactNumberSchema,
  cost: exactNumberSchema,
});

const LEFT_OUT = 'Left out for whoever does not see costs';

const detailsSchema = shiftSchema
  .extend({
    costing: costingSchema.optional().describe(LEFT_OUT),
    pointOfSale: z.object({ name: z.string(), warehouseName: z.string() }).nullable().describe('Null if RMS does not know it: then nothing is taken'),
    dishes: z
      .array(soldDishSchema.partial({ cost: true, foodCost: true, problem: true }))
      .describe(`One for every code and name, the largest sum first. cost, foodCost, problem, missing: ${LEFT_OUT}`),
    taken: z.array(takenItemSchema.partial({ cost: true })).describe(`What was taken from the stock, by name. cost: ${LEFT_OUT}`),
    versions: z
      .array(z.object({ version: z.int(), loadedAt: z.iso.datetime(), receiptCount: z.int().min(0), total: exactNumberSchema }))
      .describe('The newest first. More than one: the till has corrected the shift'),
  })
  .meta({ id: 'ShiftDetails' });

export const shiftRoute: FastifyPluginAsyncZod<Pick<ShiftReader, 'readShift'>> = async (app, { readShift }) => {
  app.get(
    '/api/shifts/:id',
    {
      config: { access: { section: 'sales_and_shifts', level: 'sees', place: 'venues' } },
      schema: {
        summary: 'One shift: what it has sold, what that costs and what it has taken from the stock',
        params: z.object({ id: idSchema }),
        response: { 200: detailsSchema, ...READING_ERRORS },
      },
    },
    async (request, reply) => {
      reply.header('cache-control', 'no-store');
      try {
        const shift = await readShift(request.params.id, scopeOf(request));
        if (!shift) return await reply.code(404).send({ error: 'not_found' });
        return sees(request, 'cost') ? shift : withoutCosts(shift);
      } catch (error) {
        return answerDatabaseFailure(request, reply, error);
      }
    },
  );
};
