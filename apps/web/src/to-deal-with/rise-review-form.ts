import { z } from 'zod';

import { personalForms } from '../forms/personal-forms.ts';
import { sendToServer } from '../forms/send.ts';
import { createReviewFormOf, recordedReviewSchema, type ReviewForm, type ReviewFormOptions } from '../reviews/review-form.ts';
import type { PriceRise } from './ask-to-deal-with.ts';
import { keyOfRise } from './describe-rise.ts';

/** Everything that the person signs: another receipt is news too, also at the same price. */
const seenSchema = z.object({ lastReceiptId: z.string(), price: z.string(), earlierPrice: z.string(), extraCost: z.string() });
export type SeenRise = z.infer<typeof seenSchema>;

const reviewedSchema = z.object({
  warehouseId: z.string(),
  stockItemId: z.string(),
  lastReceiptId: z.string(),
  price: z.string(),
  /** Always sent. Only a review that an earlier version of the page has kept does not have it. */
  extraCost: z.string().optional(),
});
const bodySchema = z.object({ id: z.string(), priceRises: z.array(reviewedSchema) });
export type RiseReviewBody = z.infer<typeof bodySchema>;

export function createRiseReviewForm(options: ReviewFormOptions<RiseReviewBody>): ReviewForm<PriceRise, SeenRise, RiseReviewBody> {
  return createReviewFormOf(
    {
      storageKey: 'rms:draft:price_rise_review',
      keyOf: keyOfRise,
      seenSchema,
      seenOf: ({ lastReceiptId, price, earlierPrice, extraCost }: PriceRise) => ({ lastReceiptId, price, earlierPrice, extraCost }),
      bodySchema,
      toBody: (id, chosen) => ({ id, priceRises: chosen.map(({ warehouseId, stockItemId, lastReceiptId, price, extraCost }) => ({ warehouseId, stockItemId, lastReceiptId, price, extraCost })) }),
    },
    options,
  );
}

export const riseReviewFormOf = personalForms((common) =>
  createRiseReviewForm({
    ...common,
    send: ({ userId, body }) => sendToServer(fetch, { url: '/api/price-rise-reviews', userId, body, answer: recordedReviewSchema }),
  }),
);
