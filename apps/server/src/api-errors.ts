import { z } from 'zod';

/** Body of every answer that is not a success. The interface chooses the words for a person by this code. */
export const apiErrorSchema = z
  .object({ error: z.enum(['database_unavailable', 'internal_error', 'invalid_request', 'not_found']) })
  .meta({ id: 'ApiError' });

export type ApiError = z.infer<typeof apiErrorSchema>;
