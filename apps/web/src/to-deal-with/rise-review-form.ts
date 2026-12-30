import { z } from 'zod';

import { sendToServer } from '../forms/send.ts';
import { openStorage } from '../lib/storage.ts';
import { createReviewFormOf, recordedReviewSchema, type ReviewForm, type ReviewFormOptions } from '../reviews/review-form.ts';
import type { PriceRise } from './ask-to-deal-with.ts';
import { keyOfRise } from './describe-rise.ts';

/** Another receipt is news too, also at the same price. */
const seenSchema = z.object({ lastReceiptId: z.string(), price: z.string() });
export type SeenRise = z.infer<typeof seenSchema>;

const bodySchema = z.object({ id: z.string(), priceRises: z.array(seenSchema.extend({ warehouseId: z.string(), stockItemId: z.string() })) });
export type RiseReviewBody = z.infer<typeof bodySchema>;

export function createRiseReviewForm(options: ReviewFormOptions<RiseReviewBody>): ReviewForm<PriceRise, SeenRise, RiseReviewBody> {
  return createReviewFormOf(
    {
      storageKey: 'rms:draft:price_rise_review',
      keyOf: keyOfRise,
      seenSchema,
      seenOf: ({ lastReceiptId, price }: PriceRise) => ({ lastReceiptId, price }),
      bodySchema,
      toBody: (id, chosen) => ({ id, priceRises: chosen.map(({ warehouseId, stockItemId, lastReceiptId, price }) => ({ warehouseId, stockItemId, lastReceiptId, price })) }),
    },
    options,
  );
}

/** Lives as long as the tab: an answer that comes after the person has left the page is not lost. */
export const riseReviewForm = createRiseReviewForm({
  storage: openStorage('sessionStorage'),
  send: ({ userId, body }) => sendToServer(fetch, { url: '/api/price-rise-reviews', userId, body, answer: recordedReviewSchema }),
  createId: () => crypto.randomUUID(),
});
