import { z } from 'zod';

import { sendToServer } from '../forms/send.ts';
import { openStorage } from '../lib/storage.ts';
import { createReviewFormOf, recordedReviewSchema, type ReviewedKind, type ReviewForm as FormOf, type ReviewFormOptions as OptionsOf } from '../reviews/review-form.ts';
import type { Shortage } from './ask-shortages.ts';
import { keyOf } from './chosen-shortages.ts';

const seenSchema = z.object({ quantity: z.string() });
export type SeenShortage = z.infer<typeof seenSchema>;

const bodySchema = z.object({ id: z.string(), shortages: z.array(z.object({ countId: z.string(), stockItemId: z.string(), quantity: z.string() })) });
export type ReviewBody = z.infer<typeof bodySchema>;

type ReviewForm = FormOf<Shortage, SeenShortage, ReviewBody>;
export type ReviewFormOptions = OptionsOf<ReviewBody>;

/** A corrected price changes only the money, and nobody has to look at the shortage again. */
const SHORTAGES: ReviewedKind<Shortage, SeenShortage, ReviewBody> = {
  storageKey: 'rms:draft:shortage_review',
  keyOf,
  seenSchema,
  seenOf: ({ quantity }) => ({ quantity }),
  bodySchema,
  toBody: (id, chosen) => ({ id, shortages: chosen.map(({ countId, stockItemId, quantity }) => ({ countId, stockItemId, quantity })) }),
};

export function createReviewForm(options: ReviewFormOptions): ReviewForm {
  return createReviewFormOf(SHORTAGES, options);
}

/** Lives as long as the tab: an answer that comes after the person has left the page is not lost. */
export const reviewForm = createReviewForm({
  storage: openStorage('sessionStorage'),
  send: ({ userId, body }) => sendToServer(fetch, { url: '/api/shortage-reviews', userId, body, answer: recordedReviewSchema }),
  createId: () => crypto.randomUUID(),
});
