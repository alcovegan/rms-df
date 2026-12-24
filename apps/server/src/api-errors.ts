import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';

import { reasonOf } from './logging.ts';

const ERROR_CODES = [
  'database_unavailable',
  'internal_error',
  'invalid_request',
  'not_found',
  /** Nobody has said who records the document, or nobody knows this person. */
  'user_unknown',
  /** The id of the document is taken by another content. */
  'recorded_differently',
  'not_first_stocktake',
  'before_first_stocktake',
] as const;

/** Body of every answer that is not a success. The interface chooses the words for a person by this code. */
export const apiErrorSchema = z
  .object({ error: z.enum(ERROR_CODES) })
  .meta({ id: 'ApiError' });

export type ApiError = z.infer<typeof apiErrorSchema>;

/** One short line in the log: pages keep asking, and the reason is the same every time. */
export function answerDatabaseFailure(request: FastifyRequest, reply: FastifyReply, error: unknown): FastifyReply {
  request.log.warn({ reason: reasonOf(error) }, 'the database is unavailable');
  return reply.code(503).send({ error: 'database_unavailable' } satisfies ApiError);
}
