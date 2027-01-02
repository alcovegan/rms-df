import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import { answerDatabaseFailure, READING_ERRORS } from '../api-errors.ts';
import { addQuestion } from '../question-route.ts';
import { idSchema } from '../stock/document-body.ts';
import type { OrderReader } from './order-reader.ts';
import { scopeOf } from '../users/identify-user.ts';
import { offAgreementSchema, orderSchema, ordersSchema, suppliersSchema } from './purchases-schemas.ts';
import type { ReadSuppliers } from './supplier-reader.ts';

export interface PurchasesReader extends OrderReader {
  readonly readSuppliers: ReadSuppliers;
}

const SEES_ORDERS = { section: 'purchase_orders', level: 'sees', place: 'venues' } as const;

/** Everything about the purchases that is only read. */
export const purchasesRoute: FastifyPluginAsyncZod<PurchasesReader> = async (app, reader) => {
  addQuestion(app, {
    url: '/api/suppliers',
    summary: 'Suppliers with the prices agreed with them: those in force today and those that begin later',
    access: { section: 'suppliers', level: 'sees', place: 'group' },
    answer: suppliersSchema,
    read: () => reader.readSuppliers(),
  });
  addQuestion(app, {
    url: '/api/purchase-orders',
    summary: 'All orders that wait and the hundred that have got something last, compared with what has come',
    access: SEES_ORDERS,
    answer: ordersSchema,
    read: async (request) => ({ orders: await reader.readOrders(scopeOf(request)) }),
  });
  addQuestion(app, {
    url: '/api/off-agreement-receipts',
    summary: 'The last hundred goods receipts without an order',
    access: { section: 'goods_receipts', level: 'sees', place: 'venues' },
    answer: offAgreementSchema,
    read: async (request) => ({ receipts: await reader.readOffAgreementReceipts(scopeOf(request)) }),
  });
  app.get(
    '/api/purchase-orders/:id',
    {
      config: { access: SEES_ORDERS },
      schema: {
        summary: 'An order compared with everything that has come for it',
        params: z.object({ id: idSchema }),
        response: { 200: orderSchema, ...READING_ERRORS },
      },
    },
    async (request, reply) => {
      reply.header('cache-control', 'no-store');
      try {
        return (await reader.readOrder(request.params.id, scopeOf(request))) ?? (await reply.code(404).send({ error: 'not_found' }));
      } catch (error) {
        return answerDatabaseFailure(request, reply, error);
      }
    },
  );
};
