import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import { answerDatabaseFailure, apiErrorSchema } from '../api-errors.ts';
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
      config: { access: { section: 'stock', level: 'sees' } },
      schema: {
        summary: 'A document as it is in force, with all corrections',
        params: z.object({ id: idSchema }),
        response: { 200: documentSchema, 400: apiErrorSchema, 401: apiErrorSchema, 404: apiErrorSchema, 503: apiErrorSchema },
      },
    },
    async (request, reply) => {
      reply.header('cache-control', 'no-store');
      try {
        return (await readDocument(request.params.id)) ?? (await reply.code(404).send({ error: 'not_found' }));
      } catch (error) {
        return answerDatabaseFailure(request, reply, error);
      }
    },
  );
};
