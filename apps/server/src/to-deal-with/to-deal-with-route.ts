import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';

import { answerDatabaseFailure, RECORDING_ERRORS } from '../api-errors.ts';
import { addQuestion } from '../question-route.ts';
import { CREATED, REFUSALS, REPEATED } from '../refusals.ts';
import { type FindUser, requireUser, userOf } from '../users/identify-user.ts';
import { riseReviewSchema, toRiseReview } from './rise-review-body.ts';
import type { RecordRiseReview } from './rise-review-store.ts';
import type { ReadToDealWith } from './to-deal-with-reader.ts';
import { recordedRiseReviewSchema, toDealWithSchema } from './to-deal-with-schemas.ts';

export interface ToDealWithRouteOptions {
  readonly readToDealWith: ReadToDealWith;
}

export const toDealWithRoute: FastifyPluginAsyncZod<ToDealWithRouteOptions> = async (app, { readToDealWith }) => {
  addQuestion(app, {
    url: '/api/to-deal-with',
    summary: 'What is worth a look today: goods that have become dearer, items below zero and dishes of the till that RMS does not know. Shortages have an address of their own',
    access: { section: 'cost', level: 'sees' },
    answer: toDealWithSchema,
    read: readToDealWith,
  });
};

export interface RiseReviewRouteOptions {
  readonly findUser: FindUser;
  readonly recordRiseReview: RecordRiseReview;
}

export const riseReviewRoute: FastifyPluginAsyncZod<RiseReviewRouteOptions> = async (app, { findUser, recordRiseReview }) => {
  requireUser(app, findUser);
  app.post(
    '/api/price-rise-reviews',
    {
      config: { access: { section: 'suppliers', level: 'decides' } },
      schema: {
        summary: 'Records that somebody has looked at these rises: from now on the next price is compared with the new one. Changes neither prices nor the stock. Safe to repeat with the same id',
        body: riseReviewSchema,
        response: { [CREATED]: recordedRiseReviewSchema, [REPEATED]: recordedRiseReviewSchema, ...RECORDING_ERRORS },
      },
    },
    async (request, reply) => {
      const { id } = request.body;
      try {
        const outcome = await recordRiseReview(toRiseReview(request.body, userOf(request).id));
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
