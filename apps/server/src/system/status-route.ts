import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import { apiErrorSchema } from '../api-errors.ts';

const systemStatusSchema = z.object({ databaseTime: z.iso.datetime() }).meta({ id: 'SystemStatus' });

export interface StatusRouteOptions {
  /** Current time of the database, ISO 8601 in UTC. Rejects in a few seconds if the database does not answer. */
  readonly readDatabaseTime: () => Promise<string>;
}

export const statusRoute: FastifyPluginAsyncZod<StatusRouteOptions> = async (app, { readDatabaseTime }) => {
  app.get(
    '/api/system/status',
    {
      config: { access: { section: 'system', level: 'sees', place: 'none' }, isOpen: true },
      schema: {
        summary: 'Shows that the server and the database work together',
        response: { 200: systemStatusSchema, 503: apiErrorSchema },
      },
    },
    async (request, reply) => {
      reply.header('cache-control', 'no-store');
      try {
        return { databaseTime: await readDatabaseTime() };
      } catch (error) {
        // One short line: the page keeps asking, and the reason is the same every time.
        request.log.warn({ reason: String(error) }, 'the database is unavailable');
        return reply.code(503).send({ error: 'database_unavailable' });
      }
    },
  );
};
