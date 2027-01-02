import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import { answerDatabaseFailure, READING_ERRORS } from '../api-errors.ts';
import { viewOf } from '../users/identify-user.ts';
import { idSchema } from './document-body.ts';
import type { ReadDocument } from './document-reader.ts';
import { documentSchema } from './stock-schemas.ts';

export interface DocumentRouteOptions {
  readonly readDocument: ReadDocument;
}

export const documentRoute: FastifyPluginAsyncZod<DocumentRouteOptions> = async (app, { readDocument }) => {
  app.get(
    '/api/documents/:id',
    {
      config: { access: { section: 'stock', level: 'sees', or: [{ section: 'goods_receipts', level: 'sees' }], place: 'venues' } },
      schema: {
        summary: 'A document as it is in force, with all corrections',
        params: z.object({ id: idSchema }),
        response: { 200: documentSchema, ...READING_ERRORS },
      },
    },
    async (request, reply) => {
      reply.header('cache-control', 'no-store');
      try {
        return (await readDocument(request.params.id, viewOf(request))) ?? (await reply.code(404).send({ error: 'not_found' }));
      } catch (error) {
        return answerDatabaseFailure(request, reply, error);
      }
    },
  );
};
