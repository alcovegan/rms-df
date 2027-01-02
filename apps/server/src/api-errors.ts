import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';

import { reasonOf } from './logging.ts';

const ERROR_CODES = [
  'database_unavailable',
  'internal_error',
  'invalid_request',
  'not_found',
  /** Nobody is signed in, or not any more. */
  'user_unknown',
  /** The page believes that somebody else is signed in. */
  'user_changed',
  /** The same for a number that nobody has, so that nobody learns whose numbers are known here. */
  'wrong_phone_or_password',
  /** The answer says when it is worth trying again. */
  'too_many_attempts',
  'owner_only',
  /** The section is closed for the person or only open for a look, or what is common needs a role for the whole group. */
  'not_allowed',
  /** What an owner may do is not given on a page. */
  'owner_keeps_role',
  'phone_taken',
  /** Without one nobody could sign in with the password. */
  'phone_missing',
  /** Unknown, used, cancelled or too old: the link does not say which. */
  'invitation_over',
  /** The id of the document is taken by another content. */
  'recorded_differently',
  'not_first_stocktake',
  'before_first_stocktake',
  /** Something was counted that no document has touched yet. */
  'no_opening_balance',
  /** An ingredient would be below zero, now or at a later moment. The answer names them. */
  'not_enough',
  'no_recipe',
  /** Another recipe is in force than the one that the person has seen. */
  'recipe_changed',
  /** A preparation would contain itself, directly or through others. */
  'recipe_in_circle',
  /** A preparation is made by the kitchen and not bought. */
  'not_goods',
  /** Another agreed price is in force than the one that the person has seen, or none at all. */
  'agreed_price_changed',
  'order_of_another_warehouse',
  /** Somebody has corrected the document since the person has looked at it, or what they have reviewed is not open any more as they have seen it. */
  'changed_meanwhile',
  /** Another city, brand, legal entity, venue or warehouse is called so. The answer names the field. */
  'name_taken',
  /** An umbrella brand would belong to another brand itself. */
  'umbrella_has_umbrella',
] as const;

/** Body of every answer that is not a success. The interface chooses the words for a person by this code. */
export const apiErrorSchema = z
  .object({ error: z.enum(ERROR_CODES) })
  .meta({ id: 'ApiError' });

/** Answers of an address that shows something. */
export const QUESTION_ERRORS = { 401: apiErrorSchema, 403: apiErrorSchema, 503: apiErrorSchema } as const;

/** The same for one that is asked about something in particular. */
export const READING_ERRORS = { ...QUESTION_ERRORS, 400: apiErrorSchema, 404: apiErrorSchema } as const;

/** Answers of an address that records something. */
export const RECORDING_ERRORS = {
  400: apiErrorSchema,
  401: apiErrorSchema,
  403: apiErrorSchema,
  404: apiErrorSchema,
  409: apiErrorSchema,
  503: apiErrorSchema,
} as const;

export type ApiError = z.infer<typeof apiErrorSchema>;

/** One short line in the log: pages keep asking, and the reason is the same every time. */
export function answerDatabaseFailure(request: FastifyRequest, reply: FastifyReply, error: unknown): FastifyReply {
  request.log.warn({ reason: reasonOf(error) }, 'the database is unavailable');
  return reply.code(503).send({ error: 'database_unavailable' } satisfies ApiError);
}
