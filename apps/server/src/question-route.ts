import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { z } from 'zod';

import type { RouteAccess } from './access-declaration.ts';
import { answerDatabaseFailure, QUESTION_ERRORS } from './api-errors.ts';

export interface QuestionOptions<Answer extends z.ZodType> {
  readonly url: string;
  readonly summary: string;
  readonly access: RouteAccess;
  readonly answer: Answer;
  /** Rejects in a few seconds if the database does not answer. Asks the request for the scope if the data belong to venues. */
  readonly read: (request: FastifyRequest) => Promise<z.input<Answer>>;
}

/** An address without parameters that shows something from the database. */
export function addQuestion<Answer extends z.ZodType>(
  app: FastifyInstance,
  { url, summary, access, answer, read }: QuestionOptions<Answer>,
): void {
  app.get(url, { config: { access }, schema: { summary, response: { 200: answer, ...QUESTION_ERRORS } } }, async (request, reply) => {
    reply.header('cache-control', 'no-store');
    try {
      return await read(request);
    } catch (error) {
      return answerDatabaseFailure(request, reply, error);
    }
  });
}
