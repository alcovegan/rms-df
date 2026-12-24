import { COUNTED_QUANTITY, decimal, findNumberProblem, type MovementKind, type NumberRule, PRICE, RECEIVED_QUANTITY } from '@rms/domain';
import { z } from 'zod';

import type { DocumentContent } from './document-content.ts';

const MOST_LINES = 200;

const idSchema = z.uuid().toLowerCase();

function numberSchema(rule: NumberRule) {
  return z
    .string()
    .refine((text) => findNumberProblem(text, rule) === undefined)
    .describe(`An exact number as text: less than ${rule.limit}, at most ${rule.decimalPlaces} decimal places`);
}

function linesSchema(quantity: NumberRule) {
  const line = z.object({ stockItemId: idSchema, quantity: numberSchema(quantity), price: numberSchema(PRICE).describe('Roubles for a unit') });
  return z.array(line).min(1).max(MOST_LINES);
}

const documentSchema = z.object({
  id: idSchema.describe('Made by the phone. The same document sent again has the same id'),
  warehouseId: idSchema,
  happenedAt: z.iso.datetime({ offset: true }),
});

/** An item may stand in two lines: a part of it came at another price. */
export const goodsReceiptSchema = documentSchema.extend({ lines: linesSchema(RECEIVED_QUANTITY) }).meta({ id: 'GoodsReceipt' });

export const stocktakeSchema = documentSchema
  .extend({
    lines: linesSchema(COUNTED_QUANTITY).refine((lines) => new Set(lines.map(({ stockItemId }) => stockItemId)).size === lines.length, {
      error: 'An item can be counted only once',
    }),
  })
  .meta({ id: 'Stocktake' });

export type DocumentBody = z.output<typeof goodsReceiptSchema>;

export function toContent(kind: MovementKind, { warehouseId, happenedAt, lines }: DocumentBody, authorId: string): DocumentContent {
  return {
    kind,
    warehouseId,
    authorId,
    happenedAt: new Date(happenedAt),
    lines: lines.map(({ stockItemId, quantity, price }) => ({
      stockItemId,
      quantity: decimal(quantity),
      price: decimal(price),
    })),
  };
}
