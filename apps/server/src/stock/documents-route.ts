import type { AccessDeclaration, MovementKind } from '@rms/domain';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';

import { answerDatabaseFailure, RECORDING_ERRORS } from '../api-errors.ts';
import { CREATED, REFUSALS, REPEATED } from '../refusals.ts';
import { type FindUser, requireUser, userOf } from '../users/identify-user.ts';
import { goodsReceiptSchema, stocktakeSchema, toContent } from './document-body.ts';
import type { RecordDocument } from './document-store.ts';
import { receivedSchema, recordedSchema } from './stock-schemas.ts';

interface DocumentAddress {
  readonly kind: MovementKind;
  readonly url: string;
  readonly summary: string;
  readonly access: AccessDeclaration;
  readonly body: typeof goodsReceiptSchema | typeof stocktakeSchema;
  readonly answer: typeof receivedSchema | typeof recordedSchema;
}

const ADDRESSES: readonly DocumentAddress[] = [
  {
    kind: 'goods_receipt',
    url: '/api/goods-receipts',
    summary: 'Records goods that have arrived. Safe to repeat with the same id',
    access: { section: 'goods_receipts', level: 'decides' },
    body: goodsReceiptSchema,
    answer: receivedSchema,
  },
  {
    kind: 'stocktake',
    url: '/api/stocktakes',
    summary: 'Records the opening balance of items: the first stocktake. Safe to repeat with the same id',
    access: { section: 'stock', level: 'decides' },
    body: stocktakeSchema,
    answer: recordedSchema,
  },
];

export interface DocumentsRouteOptions {
  readonly findUser: FindUser;
  readonly recordDocument: RecordDocument;
}

export const documentsRoute: FastifyPluginAsyncZod<DocumentsRouteOptions> = async (app, { findUser, recordDocument }) => {
  requireUser(app, findUser);
  for (const { kind, url, summary, access, body, answer } of ADDRESSES) {
    app.post(
      url,
      {
        config: { access },
        schema: {
          summary,
          body,
          response: { [CREATED]: answer, [REPEATED]: answer, ...RECORDING_ERRORS },
        },
      },
      async (request, reply) => {
        const { id } = request.body;
        try {
          const outcome = await recordDocument({ id, ...toContent(kind, request.body, userOf(request).id) });
          if (outcome.state === 'refused') {
            const { status, error } = REFUSALS[outcome.reason];
            return await reply.code(status).send({ error });
          }
          return await reply.code(outcome.state === 'recorded' ? CREATED : REPEATED).send({ id, items: [...outcome.items] });
        } catch (error) {
          return answerDatabaseFailure(request, reply, error);
        }
      },
    );
  }
};
