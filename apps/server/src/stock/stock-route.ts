import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import { answerDatabaseFailure, apiErrorSchema } from '../api-errors.ts';
import { addQuestion } from '../question-route.ts';
import { auditLogSchema, stockItemsSchema, stockSchema, warehousesSchema } from './stock-schemas.ts';
import type { StockReader } from './stock-store.ts';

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
  addQuestion(app, {
    url: '/api/audit-log',
    summary: 'Who recorded what and when',
    access: SEES_STOCK,
    answer: auditLogSchema,
    read: async () => ({ entries: await reader.readAuditLog() }),
  });

  app.get(
    '/api/warehouses/:id/stock',
    {
      config: { access: SEES_STOCK },
      schema: {
        summary: 'Balances of the items that have ever moved in the warehouse',
        params: z.object({ id: z.uuid() }),
        response: { 200: stockSchema, 400: apiErrorSchema, 404: apiErrorSchema, 503: apiErrorSchema },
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
