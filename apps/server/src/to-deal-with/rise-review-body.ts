import { type Decimal, decimal, MOST_REVIEWED_AT_ONCE } from '@rms/domain';
import { z } from 'zod';

import { idSchema } from '../stock/document-body.ts';

const reviewedRiseSchema = z.object({
  warehouseId: idSchema,
  stockItemId: idSchema,
  lastReceiptId: idSchema,
  price: z
    .string()
    .regex(/^\d+(\.\d+)?$/)
    .describe('Of the last receipt, exactly as /api/to-deal-with has told it'),
});

export const riseReviewSchema = z
  .object({
    id: idSchema.describe('Made by the phone. The same review sent again has the same id'),
    priceRises: z
      .array(reviewedRiseSchema)
      .min(1)
      .max(MOST_REVIEWED_AT_ONCE)
      .refine((rises) => new Set(rises.map(keyOf)).size === rises.length, { error: 'A rise can be reviewed only once' }),
  })
  .meta({ id: 'NewPriceRiseReview' });

/** A rise as somebody has seen it. */
export interface SeenRise {
  readonly warehouseId: string;
  readonly stockItemId: string;
  readonly lastReceiptId: string;
  readonly price: Decimal;
}

/** What somebody has reviewed, whoever keeps it. */
export interface RiseReviewContent {
  readonly authorId: string;
  readonly priceRises: readonly SeenRise[];
}

export interface RiseReviewToRecord extends RiseReviewContent {
  readonly id: string;
}

/** An item has one open rise at most in a warehouse. */
export function keyOf({ warehouseId, stockItemId }: Pick<SeenRise, 'warehouseId' | 'stockItemId'>): string {
  return `${warehouseId}/${stockItemId}`;
}

export function toRiseReview({ id, priceRises }: z.output<typeof riseReviewSchema>, authorId: string): RiseReviewToRecord {
  return { id, authorId, priceRises: priceRises.map((one) => ({ ...one, price: decimal(one.price) })) };
}

export function isSameRise(one: SeenRise, other: SeenRise): boolean {
  return keyOf(one) === keyOf(other) && one.lastReceiptId === other.lastReceiptId && one.price.toString() === other.price.toString();
}

/** Whether a review is the same one sent again. Values count, not how they are written, and not their order. */
export function isSameRiseReview(one: RiseReviewContent, other: RiseReviewContent): boolean {
  const byKey = new Map(other.priceRises.map((rise) => [keyOf(rise), rise]));
  const isThere = (rise: SeenRise): boolean => {
    const same = byKey.get(keyOf(rise));
    return same !== undefined && isSameRise(rise, same);
  };
  return one.authorId === other.authorId && one.priceRises.length === other.priceRises.length && one.priceRises.every(isThere);
}
