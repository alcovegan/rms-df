import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import { answerDatabaseFailure, apiErrorSchema } from '../api-errors.ts';
import { addQuestion } from '../question-route.ts';
import { idSchema } from './document-body.ts';
import { auditLogSchema, stockItemsSchema, stockSchema, warehousesSchema } from './stock-schemas.ts';
import { SHOWN_ENTRIES, type StockReader } from './stock-store.ts';

const SEES_STOCK = { section: 'stock', level: 'sees' } as const;

export const stockRoute: FastifyPluginAsyncZod<StockReader> = async (app, reader) => {
  addQuestion(app, {
    url: '/api/warehouses',
    summary: 'Warehouses of the group',
    access: SEES_STOCK,
    answer: warehousesSchema,
    read: async () => ({ warehouses: await reader.readWarehouses() }),
  });
  addQuestion(app, {
    url: '/api/stock-items',
    summary: 'Everything that is bought and kept in stock',
    access: SEES_STOCK,
    answer: stockItemsSchema,
    read: async () => ({ stockItems: await reader.readStockItems() }),
  });
  app.get(
    '/api/audit-log',
    {
      config: { access: SEES_STOCK },
      schema: {
        summary: 'Who recorded what and when, a hundred entries at once',
        querystring: z.object({ before: idSchema.optional().describe('An entry: the hundred before it come. Without it the latest ones') }),
        response: { 200: auditLogSchema, 400: apiErrorSchema, 401: apiErrorSchema, 404: apiErrorSchema, 503: apiErrorSchema },
      },
    },
    async (request, reply) => {
      reply.header('cache-control', 'no-store');
      try {
        const entries = await reader.readAuditLog(request.query.before);
        if (!entries) return await reply.code(404).send({ error: 'not_found' });
        return { entries: entries.slice(0, SHOWN_ENTRIES), hasOlder: entries.length > SHOWN_ENTRIES };
      } catch (error) {
        return answerDatabaseFailure(request, reply, error);
      }
    },
  );

  app.get(
    '/api/warehouses/:id/stock',
    {
      config: { access: SEES_STOCK },
      schema: {
        summary: 'Balances of the items that have ever moved in the warehouse',
        params: z.object({ id: z.uuid() }),
        response: { 200: stockSchema, 400: apiErrorSchema, 401: apiErrorSchema, 404: apiErrorSchema, 503: apiErrorSchema },
      },
    },
    async (request, reply) => {
      reply.header('cache-control', 'no-store');
      try {
        const items = await reader.readStock(request.params.id);
        return items ? { items } : await reply.code(404).send({ error: 'not_found' });
      } catch (error) {
        return answerDatabaseFailure(request, reply, error);
      }
    },
  );
};
