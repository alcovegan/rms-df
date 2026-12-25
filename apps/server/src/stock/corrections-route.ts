import type { MovementKind } from '@rms/domain';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import { answerDatabaseFailure, RECORDING_ERRORS } from '../api-errors.ts';
import { CREATED, REFUSALS, REPEATED } from '../refusals.ts';
import { type FindUser, requireUser, userOf } from '../users/identify-user.ts';
import type { CorrectPrices } from './correction-store.ts';
import { idSchema, priceCorrectionSchema, toCorrection } from './document-body.ts';
import { correctedSchema } from './stock-schemas.ts';

/** Whoever may record a document may also correct it. */
const ADDRESSES = [
  { kind: 'goods_receipt', url: '/api/goods-receipts/:id/corrections', access: { section: 'goods_receipts', level: 'decides' } },
  { kind: 'stocktake', url: '/api/stocktakes/:id/corrections', access: { section: 'stock', level: 'decides' } },
] as const satisfies readonly { readonly kind: MovementKind; readonly url: string; readonly access: object }[];

export interface CorrectionsRouteOptions {
  readonly findUser: FindUser;
  readonly correctPrices: CorrectPrices;
}

export const correctionsRoute: FastifyPluginAsyncZod<CorrectionsRouteOptions> = async (app, { findUser, correctPrices }) => {
  requireUser(app, findUser);
  for (const { kind, url, access } of ADDRESSES) {
    app.post(
      url,
      {
        config: { access },
        schema: {
          summary: 'Records other prices as a new version of the document and calculates everything that follows. Safe to repeat',
          params: z.object({ id: idSchema }),
          body: priceCorrectionSchema,
          response: { [CREATED]: correctedSchema, [REPEATED]: correctedSchema, ...RECORDING_ERRORS },
        },
      },
      async (request, reply) => {
        const about = { documentId: request.params.id, kind, authorId: userOf(request).id };
        try {
          const outcome = await correctPrices(toCorrection(request.body, about));
          if (outcome.state === 'refused') {
            const { status, error } = REFUSALS[outcome.reason];
            return await reply.code(status).send({ error });
          }
          const items = [...outcome.items];
          return await reply.code(outcome.state === 'recorded' ? CREATED : REPEATED).send({ id: request.body.id, items });
        } catch (error) {
          return answerDatabaseFailure(request, reply, error);
        }
      },
    );
  }
};
