import type { GroupSection } from '@rms/domain';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import { answerDatabaseFailure, READING_ERRORS } from '../api-errors.ts';
import { addQuestion } from '../question-route.ts';
import { scopeOf, viewOf } from '../users/identify-user.ts';
import { idSchema } from './document-body.ts';
import { auditLogSchema, stockItemsSchema, stockSchema, warehousesSchema } from './stock-schemas.ts';
import { SHOWN_ENTRIES, type StockReader } from './stock-store.ts';

const SEES_STOCK = { section: 'stock', level: 'sees' } as const;
const SEES_RECEIPTS = { section: 'goods_receipts', level: 'sees' } as const;
const SEES_ORDERS = { section: 'purchase_orders', level: 'sees' } as const;

export const stockRoute: FastifyPluginAsyncZod<StockReader> = async (app, reader) => {
  addQuestion(app, {
    url: '/api/warehouses',
    summary: 'Warehouses where the person sees stock, goods receipts or orders, each with what they may do there. Those of the whole group only for a role for all of it',
    access: { ...SEES_STOCK, or: [SEES_RECEIPTS, SEES_ORDERS], place: 'venues' },
    answer: warehousesSchema,
    read: async (request) => {
      const { scope, levelAt } = viewOf(request);
      const warehouses = await reader.readWarehouses(scope);
      return {
        warehouses: warehouses.map((warehouse) => {
          const level = (section: GroupSection) => levelAt(section, warehouse.venueId);
          return { ...warehouse, levels: { stock: level('stock'), goods_receipts: level('goods_receipts'), purchase_orders: level('purchase_orders') } };
        }),
      };
    },
  });
  addQuestion(app, {
    url: '/api/stock-items',
    summary: 'Everything that is bought and kept in stock',
    access: { ...SEES_STOCK, or: [SEES_RECEIPTS, SEES_ORDERS, { section: 'suppliers', level: 'sees' }, { section: 'recipes', level: 'sees' }], place: 'group' },
    answer: stockItemsSchema,
    read: async () => ({ stockItems: await reader.readStockItems() }),
  });
  app.get(
    '/api/audit-log',
    {
      config: { access: { ...SEES_STOCK, place: 'venues' } },
      schema: {
        summary: 'Who recorded what and when, as far as the person sees it, a hundred entries at once',
        querystring: z.object({ before: idSchema.optional().describe('An entry: the hundred before it come. Without it the latest ones') }),
        response: { 200: auditLogSchema, ...READING_ERRORS },
      },
    },
    async (request, reply) => {
      reply.header('cache-control', 'no-store');
      try {
        const entries = await reader.readAuditLog(request.query.before, viewOf(request));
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
      config: { access: { ...SEES_STOCK, place: 'venues' } },
      schema: {
        summary: 'Balances of the items that have ever moved in the warehouse',
        params: z.object({ id: z.uuid() }),
        response: { 200: stockSchema, ...READING_ERRORS },
      },
    },
    async (request, reply) => {
      reply.header('cache-control', 'no-store');
      try {
        const items = await reader.readStock(request.params.id, scopeOf(request));
        return items ? { items } : await reply.code(404).send({ error: 'not_found' });
      } catch (error) {
        return answerDatabaseFailure(request, reply, error);
      }
    },
  );
};
