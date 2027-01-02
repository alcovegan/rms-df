import type { FastifyInstance } from 'fastify';
import type { z } from 'zod';

import type { RouteAccess } from './access-declaration.ts';
import { answerDatabaseFailure, QUESTION_ERRORS } from './api-errors.ts';
import { isAbout, type RequestAbout } from './users/identify-user.ts';

type Place = RouteAccess['place'];

export interface QuestionOptions<Answer extends z.ZodType, About extends Place> {
  readonly url: string;
  readonly summary: string;
  readonly access: RouteAccess & { readonly place: About };
  readonly answer: Answer;
  /** Rejects in a few seconds if the database does not answer. Asks the request for the scope if the data belong to venues. */
  readonly read: (request: RequestAbout<About>) => Promise<z.input<Answer>>;
}

/** An address without parameters that shows something from the database. */
export function addQuestion<Answer extends z.ZodType, About extends Place>(
  app: FastifyInstance,
  { url, summary, access, answer, read }: QuestionOptions<Answer, About>,
): void {
  app.get(url, { config: { access }, schema: { summary, response: { 200: answer, ...QUESTION_ERRORS } } }, async (request, reply) => {
    reply.header('cache-control', 'no-store');
    if (!isAbout(request, access.place)) throw new Error(`${url} has lost its place`);
    try {
      return await read(request);
    } catch (error) {
      return answerDatabaseFailure(request, reply, error);
    }
  });
}
