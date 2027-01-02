import type { FastifyReply, FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import { answerDatabaseFailure, RECORDING_ERRORS } from '../api-errors.ts';
import { CREATED, REFUSALS, REPEATED } from '../refusals.ts';
import { scopeOf, userOf } from '../users/identify-user.ts';
import type { RouteAccess } from '../access-declaration.ts';
import { purchaseOrderSchema, toOrder } from './order-body.ts';
import type { OrderOutcome, RecordOrder } from './order-store.ts';
import { agreedPriceSchema, toAgreedPrice } from './price-body.ts';
import type { PriceOutcome, RecordAgreedPrice } from './price-store.ts';

const recordedSchema = z.object({ id: z.uuid() }).meta({ id: 'RecordedPurchase' });
const ANSWERS = { [CREATED]: recordedSchema, [REPEATED]: recordedSchema, ...RECORDING_ERRORS } as const;

/** A manager decides within a limit, and as long as nobody can set one they order as much as they want. */
const ORDERING: RouteAccess = { section: 'purchase_orders', level: 'decides_within', place: 'venues' };

export interface PurchasesRecordingOptions {
  readonly recordAgreedPrice: RecordAgreedPrice;
  readonly recordOrder: RecordOrder;
}

async function answerRecording(request: FastifyRequest, reply: FastifyReply, id: string, record: () => Promise<PriceOutcome | OrderOutcome>) {
  try {
    const outcome = await record();
    if (outcome.state === 'refused') {
      const { status, error } = REFUSALS[outcome.reason];
      return await reply.code(status).send({ error });
    }
    return await reply.code(outcome.state === 'recorded' ? CREATED : REPEATED).send({ id });
  } catch (error) {
    return answerDatabaseFailure(request, reply, error);
  }
}

export const purchasesRecordingRoute: FastifyPluginAsyncZod<PurchasesRecordingOptions> = async (app, { recordAgreedPrice, recordOrder }) => {
  app.post(
    '/api/agreed-prices',
    {
      config: { access: { section: 'suppliers', level: 'decides', place: 'group' } },
      schema: { summary: 'Records a price that is agreed with a supplier for some days. Safe to repeat with the same id', body: agreedPriceSchema, response: ANSWERS },
    },
    (request, reply) => answerRecording(request, reply, request.body.id, () => recordAgreedPrice(toAgreedPrice(request.body, userOf(request).id))),
  );
  app.post(
    '/api/purchase-orders',
    {
      config: { access: ORDERING },
      schema: { summary: 'Records an order at the agreed prices of today. Safe to repeat with the same id', body: purchaseOrderSchema, response: ANSWERS },
    },
    (request, reply) => answerRecording(request, reply, request.body.id, () => recordOrder(toOrder(request.body, userOf(request).id), scopeOf(request))),
  );
};
