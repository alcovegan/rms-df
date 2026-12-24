import { COUNTED_QUANTITY, decimal, findNumberProblem, type MovementKind, type NumberRule, PRICE, RECEIVED_QUANTITY } from '@rms/domain';
import { z } from 'zod';

import type { DocumentContent } from './document-content.ts';

const MOST_LINES = 200;
/** Long before RMS: such a moment is a mistake of the program that sends it. */
const EARLIEST_MOMENT = Date.UTC(2000, 0);
/** A year with five digits is written in a way that PostgreSQL does not read. An offset can lead there. */
const AFTER_LAST_MOMENT = Date.UTC(10_000, 0);

const idSchema = z.uuid().toLowerCase();

function numberSchema(rule: NumberRule) {
  return z
    .string()
    .refine((text) => findNumberProblem(text, rule) === undefined)
    .describe(`An exact number as text: less than ${rule.limit}, at most ${rule.decimalPlaces} decimal places`);
}

const momentSchema = z.iso
  .datetime({ offset: true })
  .refine((text) => {
    const moment = Date.parse(text);
    return moment >= EARLIEST_MOMENT && moment < AFTER_LAST_MOMENT;
  })
  .describe('By the clock of the database, see /api/clock. Not before the year 2000 and not more than 5 minutes ahead');

function linesSchema(quantity: NumberRule) {
  const line = z.object({ stockItemId: idSchema, quantity: numberSchema(quantity), price: numberSchema(PRICE).describe('Roubles for a unit') });
  return z.array(line).min(1).max(MOST_LINES);
}

const documentSchema = z.object({
  id: idSchema.describe('Made by the phone. The same document sent again has the same id'),
  warehouseId: idSchema,
  happenedAt: momentSchema,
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
