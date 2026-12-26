import { COUNTED_QUANTITY, decimal, findNumberProblem, type MovementKind, type NumberRule, PRICE, RECEIVED_QUANTITY, RECIPE_QUANTITY } from '@rms/domain';
import { z } from 'zod';

import type { CountContent } from './count-content.ts';
import type { CookingContent, DocumentContent, PriceCorrection } from './document-content.ts';

export const MOST_LINES = 200;
/** Long before RMS: such a moment is a mistake of the program that sends it. */
const EARLIEST_MOMENT = Date.UTC(2000, 0);
/** A year with five digits is written in a way that PostgreSQL does not read. An offset can lead there. */
const AFTER_LAST_MOMENT = Date.UTC(10_000, 0);

export const idSchema = z.uuid().toLowerCase();

export function numberSchema(rule: NumberRule) {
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

/** For everything that is counted. */
function isEveryItemOnce(lines: readonly { readonly stockItemId: string }[]): boolean {
  return new Set(lines.map(({ stockItemId }) => stockItemId)).size === lines.length;
}
const ONCE = { error: 'An item can be counted only once' } as const;

/** There is no year 0 in PostgreSQL. */
const FIRST_DAY = '0001-01-01';
export const daySchema = z.iso.date().refine((day) => day >= FIRST_DAY);

const documentSchema = z.object({
  id: idSchema.describe('Made by the phone. The same document sent again has the same id'),
  warehouseId: idSchema,
  happenedAt: momentSchema,
});

/** An item may stand in two lines: a part of it came at another price. */
export const goodsReceiptSchema = documentSchema
  .extend({
    purchaseOrderId: idSchema.optional().describe('The order that the goods have come for. Without it the receipt is an off-agreement purchase'),
    lines: linesSchema(RECEIVED_QUANTITY),
  })
  .meta({ id: 'GoodsReceipt' });

export const stocktakeSchema = documentSchema
  .extend({
    lines: linesSchema(COUNTED_QUANTITY).refine(isEveryItemOnce, ONCE),
  })
  .meta({ id: 'Stocktake' });

/** Without a price: what is found is worth the average price of the books. */
export const stockCountSchema = documentSchema
  .extend({
    lines: z
      .array(z.object({ stockItemId: idSchema, quantity: numberSchema(COUNTED_QUANTITY) }))
      .min(1)
      .max(MOST_LINES)
      .refine(isEveryItemOnce, ONCE),
  })
  .meta({ id: 'StockCount' });

export function toCount({ warehouseId, happenedAt, lines }: z.output<typeof stockCountSchema>, authorId: string): CountContent {
  return {
    warehouseId,
    authorId,
    happenedAt: new Date(happenedAt),
    lines: lines.map(({ stockItemId, quantity }) => ({ stockItemId, quantity: decimal(quantity) })),
  };
}

export type DocumentBody = z.output<typeof goodsReceiptSchema>;

export function toContent(kind: MovementKind, { warehouseId, happenedAt, purchaseOrderId, lines }: DocumentBody, authorId: string): DocumentContent {
  return {
    kind,
    warehouseId,
    authorId,
    happenedAt: new Date(happenedAt),
    ...(kind === 'goods_receipt' && { purchase: { orderId: purchaseOrderId ?? null } }),
    lines: lines.map(({ stockItemId, quantity, price }) => ({
      stockItemId,
      quantity: decimal(quantity),
      price: decimal(price),
    })),
  };
}

export const cookingSchema = documentSchema
  .extend({
    preparationId: idSchema,
    quantity: numberSchema(RECIPE_QUANTITY).describe('What has really come out'),
    recipeId: idSchema.describe('The recipe that the person has seen'),
  })
  .meta({ id: 'Cooking' });

export function toCooking({ warehouseId, happenedAt, preparationId, quantity, recipeId }: z.output<typeof cookingSchema>, authorId: string): CookingContent {
  return { warehouseId, authorId, happenedAt: new Date(happenedAt), preparationId, quantity: decimal(quantity), recipeId };
}

const newPriceSchema = z.object({ lineNumber: z.int().min(1).max(MOST_LINES), price: numberSchema(PRICE).describe('Roubles for a unit') });

export const priceCorrectionSchema = z
  .object({
    id: idSchema.describe('Made by the phone. The same correction sent again has the same id'),
    version: z.int().min(1).describe('The version of the document that the person has seen'),
    prices: z
      .array(newPriceSchema)
      .min(1)
      .max(MOST_LINES)
      .refine((prices) => new Set(prices.map(({ lineNumber }) => lineNumber)).size === prices.length, {
        error: 'A line can have only one price',
      }),
  })
  .meta({ id: 'PriceCorrection' });

export function toCorrection(
  { id, version, prices }: z.output<typeof priceCorrectionSchema>,
  about: Pick<PriceCorrection, 'documentId' | 'kind' | 'authorId'>,
): PriceCorrection {
  return { ...about, id, version, prices: new Map(prices.map(({ lineNumber, price }) => [lineNumber, decimal(price)])) };
}
