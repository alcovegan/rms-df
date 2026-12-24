import type { AccessDeclaration, MovementKind } from '@rms/domain';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';

import { answerDatabaseFailure, type ApiError, apiErrorSchema } from '../api-errors.ts';
import { type FindUser, requireUser, userOf } from '../users/identify-user.ts';
import { goodsReceiptSchema, stocktakeSchema, toContent } from './document-body.ts';
import type { DocumentRefusal, RecordDocument } from './document-store.ts';
import { recordedSchema } from './stock-schemas.ts';

const CREATED = 201;
const REPEATED = 200;

const REFUSALS: Readonly<Record<DocumentRefusal, { readonly status: 400 | 404 | 409; readonly error: ApiError['error'] }>> = {
  happens_later: { status: 400, error: 'invalid_request' },
  not_found: { status: 404, error: 'not_found' },
  recorded_differently: { status: 409, error: 'recorded_differently' },
  not_first_stocktake: { status: 409, error: 'not_first_stocktake' },
  before_first_stocktake: { status: 409, error: 'before_first_stocktake' },
};

interface DocumentAddress {
  readonly kind: MovementKind;
  readonly url: string;
  readonly summary: string;
  readonly access: AccessDeclaration;
  readonly body: typeof goodsReceiptSchema | typeof stocktakeSchema;
}

const ADDRESSES: readonly DocumentAddress[] = [
  {
    kind: 'goods_receipt',
    url: '/api/goods-receipts',
    summary: 'Records goods that have arrived. Safe to repeat with the same id',
    access: { section: 'goods_receipts', level: 'decides' },
    body: goodsReceiptSchema,
  },
  {
    kind: 'stocktake',
    url: '/api/stocktakes',
    summary: 'Records the opening balance of items: the first stocktake. Safe to repeat with the same id',
    access: { section: 'stock', level: 'decides' },
    body: stocktakeSchema,
  },
];

export interface DocumentsRouteOptions {
  readonly findUser: FindUser;
  readonly recordDocument: RecordDocument;
}

export const documentsRoute: FastifyPluginAsyncZod<DocumentsRouteOptions> = async (app, { findUser, recordDocument }) => {
  requireUser(app, findUser);
  for (const { kind, url, summary, access, body } of ADDRESSES) {
    app.post(
      url,
      {
        config: { access },
        schema: {
          summary,
          body,
          response: {
            [CREATED]: recordedSchema,
            [REPEATED]: recordedSchema,
            400: apiErrorSchema,
            401: apiErrorSchema,
            404: apiErrorSchema,
            409: apiErrorSchema,
            503: apiErrorSchema,
          },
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
