import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';

import { answerDatabaseFailure, RECORDING_ERRORS } from '../api-errors.ts';
import { addQuestion } from '../question-route.ts';
import { CREATED, REFUSALS, REPEATED } from '../refusals.ts';
import { type FindUser, requireUser, userOf } from '../users/identify-user.ts';
import { shortageReviewSchema, toReview } from './review-body.ts';
import type { RecordReview } from './review-store.ts';
import type { ReadShortages } from './shortage-reader.ts';
import { recordedReviewSchema, shortagesSchema } from './shortage-schemas.ts';

export interface ShortagesRouteOptions {
  readonly readShortages: ReadShortages;
}

export const shortagesRoute: FastifyPluginAsyncZod<ShortagesRouteOptions> = async (app, { readShortages }) => {
  addQuestion(app, {
    url: '/api/shortages',
    summary: 'What the counts have found missing and nobody has reviewed yet, by warehouse',
    access: { section: 'stock', level: 'sees' },
    answer: shortagesSchema,
    read: readShortages,
  });
};

export interface ReviewRouteOptions {
  readonly findUser: FindUser;
  readonly recordReview: RecordReview;
}

export const reviewRoute: FastifyPluginAsyncZod<ReviewRouteOptions> = async (app, { findUser, recordReview }) => {
  requireUser(app, findUser);
  app.post(
    '/api/shortage-reviews',
    {
      config: { access: { section: 'stock', level: 'decides' } },
      schema: {
        summary: 'Records that nothing more is to be done about these shortages. Changes neither the stock nor its money. Safe to repeat with the same id',
        body: shortageReviewSchema,
        response: { [CREATED]: recordedReviewSchema, [REPEATED]: recordedReviewSchema, ...RECORDING_ERRORS },
      },
    },
    async (request, reply) => {
      const { id } = request.body;
      try {
        const outcome = await recordReview(toReview(request.body, userOf(request).id));
        if (outcome.state === 'refused') {
          const { status, error } = REFUSALS[outcome.reason];
          return await reply.code(status).send({ error });
        }
        return await reply.code(outcome.state === 'recorded' ? CREATED : REPEATED).send({ id });
      } catch (error) {
        return answerDatabaseFailure(request, reply, error);
      }
    },
  );
};
