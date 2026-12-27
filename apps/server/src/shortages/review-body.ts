import { type Decimal, decimal, MOST_REVIEWED_AT_ONCE } from '@rms/domain';
import { z } from 'zod';

import { idSchema } from '../stock/document-body.ts';

const reviewedShortageSchema = z.object({
  countId: idSchema.describe('The last count of the shortage'),
  stockItemId: idSchema,
  quantity: z
    .string()
    .regex(/^\d+(\.\d+)?$/)
    .describe('How much is missing, exactly as /api/shortages has told it'),
});

export const shortageReviewSchema = z
  .object({
    id: idSchema.describe('Made by the phone. The same review sent again has the same id'),
    shortages: z
      .array(reviewedShortageSchema)
      .min(1)
      .max(MOST_REVIEWED_AT_ONCE)
      .refine((shortages) => new Set(shortages.map(keyOf)).size === shortages.length, { error: 'A shortage can be reviewed only once' }),
  })
  .meta({ id: 'NewShortageReview' });

/** A shortage as somebody has seen it. */
export interface SeenShortage {
  readonly countId: string;
  readonly stockItemId: string;
  readonly quantity: Decimal;
}

/** What somebody has reviewed, whoever keeps it. */
export interface ReviewContent {
  readonly authorId: string;
  readonly shortages: readonly SeenShortage[];
}

export interface ReviewToRecord extends ReviewContent {
  readonly id: string;
}

/** Among the shortages of one moment there is only one with this last count and this item. */
export function keyOf({ countId, stockItemId }: Pick<SeenShortage, 'countId' | 'stockItemId'>): string {
  return `${countId}/${stockItemId}`;
}

export function toReview({ id, shortages }: z.output<typeof shortageReviewSchema>, authorId: string): ReviewToRecord {
  return { id, authorId, shortages: shortages.map((one) => ({ ...one, quantity: decimal(one.quantity) })) };
}

/** Whether a review is the same one sent again. Values count, not how they are written, and not their order. */
export function isSameReview(one: ReviewContent, other: ReviewContent): boolean {
  const quantities = new Map(other.shortages.map((shortage) => [keyOf(shortage), shortage.quantity.toString()]));
  return one.authorId === other.authorId && one.shortages.length === other.shortages.length && one.shortages.every((shortage) => quantities.get(keyOf(shortage)) === shortage.quantity.toString());
}
