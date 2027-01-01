import type { AccessDeclaration } from '@rms/domain';
import type { FastifyInstance } from 'fastify';
import type { z } from 'zod';

import { answerDatabaseFailure, apiErrorSchema } from './api-errors.ts';

export interface QuestionOptions<Answer extends z.ZodType> {
  readonly url: string;
  readonly summary: string;
  readonly access: AccessDeclaration;
  readonly answer: Answer;
  /** Rejects in a few seconds if the database does not answer. */
  readonly read: () => Promise<z.input<Answer>>;
}

/** An address without parameters that shows something from the database. */
export function addQuestion<Answer extends z.ZodType>(
  app: FastifyInstance,
  { url, summary, access, answer, read }: QuestionOptions<Answer>,
): void {
  app.get(url, { config: { access }, schema: { summary, response: { 200: answer, 401: apiErrorSchema, 503: apiErrorSchema } } }, async (request, reply) => {
    reply.header('cache-control', 'no-store');
    try {
      return await read();
    } catch (error) {
      return answerDatabaseFailure(request, reply, error);
    }
  });
}
