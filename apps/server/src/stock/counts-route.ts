import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import { answerDatabaseFailure, apiErrorSchema, RECORDING_ERRORS } from '../api-errors.ts';
import { CREATED, REFUSALS, REPEATED } from '../refusals.ts';
import { type FindUser, requireUser, userOf } from '../users/identify-user.ts';
import type { CountReader } from './count-reader.ts';
import type { RecordCount } from './count-store.ts';
import { idSchema, stockCountSchema, toCount } from './document-body.ts';
import { countedItemsSchema, countSheetSchema, recordedCountSchema, shownCountSchema } from './stock-schemas.ts';

const SEES_STOCK = { section: 'stock', level: 'sees' } as const;
const READING_ERRORS = { 400: apiErrorSchema, 404: apiErrorSchema, 503: apiErrorSchema } as const;

/** What there is to be counted, when that was done last, and what the counts have found. Only the last one tells quantities. */
export const countsRoute: FastifyPluginAsyncZod<CountReader> = async (app, { readCountSheet, readCountedItems, readCount }) => {
  app.get(
    '/api/warehouses/:id/count-sheet',
    {
      config: { access: SEES_STOCK },
      schema: {
        summary: 'Everything that can be counted in the warehouse. Says nothing about how much there is by the books',
        params: z.object({ id: idSchema }),
        response: { 200: countSheetSchema, ...READING_ERRORS },
      },
    },
    async (request, reply) => {
      reply.header('cache-control', 'no-store');
      try {
        const items = await readCountSheet(request.params.id);
        return items ? { items } : await reply.code(404).send({ error: 'not_found' });
      } catch (error) {
        return answerDatabaseFailure(request, reply, error);
      }
    },
  );

  app.get(
    '/api/warehouses/:id/counted-items',
    {
      // Whoever receives goods needs it, also without a look at the stock: it tells no quantity.
      config: { access: { section: 'goods_receipts', level: 'sees' } },
      schema: {
        summary: 'When the items of the warehouse were opened and counted last. Says nothing about how much there was',
        params: z.object({ id: idSchema }),
        response: { 200: countedItemsSchema, ...READING_ERRORS },
      },
    },
    async (request, reply) => {
      reply.header('cache-control', 'no-store');
      try {
        return (await readCountedItems(request.params.id)) ?? (await reply.code(404).send({ error: 'not_found' }));
      } catch (error) {
        return answerDatabaseFailure(request, reply, error);
      }
    },
  );

  app.get(
    '/api/stock-counts/:id',
    {
      config: { access: SEES_STOCK },
      schema: {
        summary: 'What a count has found, by the books as they are now and as they were when it was recorded',
        params: z.object({ id: idSchema }),
        response: { 200: shownCountSchema, ...READING_ERRORS },
      },
    },
    async (request, reply) => {
      reply.header('cache-control', 'no-store');
      try {
        const count = await readCount(request.params.id);
        return count ? { ...count, lines: [...count.lines] } : await reply.code(404).send({ error: 'not_found' });
      } catch (error) {
        return answerDatabaseFailure(request, reply, error);
      }
    },
  );
};

export interface CountRecordingOptions {
  readonly findUser: FindUser;
  readonly recordCount: RecordCount;
}

export const countRecordingRoute: FastifyPluginAsyncZod<CountRecordingOptions> = async (app, { findUser, recordCount }) => {
  requireUser(app, findUser);
  app.post(
    '/api/stock-counts',
    {
      config: { access: { section: 'stock', level: 'decides' } },
      schema: {
        summary: 'Records how much there really is, and only then tells what the books say. Safe to repeat with the same id',
        body: stockCountSchema,
        response: { [CREATED]: recordedCountSchema, [REPEATED]: recordedCountSchema, ...RECORDING_ERRORS },
      },
    },
    async (request, reply) => {
      const { id } = request.body;
      try {
        const outcome = await recordCount({ id, ...toCount(request.body, userOf(request).id) });
        if (outcome.state === 'refused') {
          const { status, error } = REFUSALS[outcome.reason];
          return await reply.code(status).send({ error });
        }
        return await reply.code(outcome.state === 'recorded' ? CREATED : REPEATED).send({ id, items: [...outcome.items] });
      } catch (error) {
        return answerDatabaseFailure(request, reply, error);
      }
    },
  );
};
