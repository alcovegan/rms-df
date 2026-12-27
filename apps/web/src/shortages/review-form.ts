import { z } from 'zod';

import { type SendingOutcome, sendToServer } from '../forms/send.ts';
import { createSendingForm, type FormState, type SendingForm } from '../forms/sending-form.ts';
import { openStorage, type TextStorage } from '../lib/storage.ts';
import type { Shortage } from './ask-shortages.ts';

const enteredReviewSchema = z.object({ userId: z.string(), /** Keys of the chosen shortages. */ chosen: z.array(z.string()) });
type EnteredReview = z.infer<typeof enteredReviewSchema>;

const sentReviewSchema = z.object({
  userId: z.string(),
  body: z.object({ id: z.string(), shortages: z.array(z.object({ countId: z.string(), stockItemId: z.string(), quantity: z.string() })) }),
});
export type SentReview = z.infer<typeof sentReviewSchema>;

const recordedSchema = z.object({ id: z.string() });
type RecordedReview = z.infer<typeof recordedSchema>;

/** The chosen shortages as the person sees them. */
type Seen = readonly Shortage[];
type Form = SendingForm<EnteredReview, SentReview, RecordedReview, Seen>;
export type ReviewFormState = FormState<EnteredReview, SentReview, RecordedReview>;

export interface ReviewForm extends Omit<Form, 'change' | 'suggest' | 'adjust'> {
  readonly chooseUser: (userId: string) => void;
  readonly setChosen: (keys: readonly string[], isChosen: boolean) => void;
  /** A fresh list has come: what is not open any more cannot be chosen. */
  readonly keepOnly: (openKeys: readonly string[]) => void;
}

export interface ReviewFormOptions {
  readonly storage: TextStorage | undefined;
  /** Never rejects. */
  readonly send: (sent: SentReview) => Promise<SendingOutcome<RecordedReview>>;
  readonly createId: () => string;
}

export function createReviewForm(options: ReviewFormOptions): ReviewForm {
  const { change, suggest: _suggest, adjust, ...form }: Form = createSendingForm({
    ...options,
    storageKey: 'rms:draft:shortage_review',
    enteredSchema: enteredReviewSchema,
    sentSchema: sentReviewSchema,
    createEmpty: (last) => ({ userId: last?.userId ?? '', chosen: [] }),
    // The list stays on the page after a recording, and it can go on at once.
    leaveRest: ({ userId }) => ({ userId, chosen: [] }),
    // Without the clock: nobody is asked when they have looked at a shortage.
    prepare: async (id, { userId }, seen) => ({
      sent: { userId, body: { id, shortages: seen.map(({ countId, stockItemId, quantity }) => ({ countId, stockItemId, quantity })) } },
    }),
  });
  const entered = () => form.getState().entered;
  /** Whoever touches the form after a recording goes on with the next review. */
  const goOn = (next: Partial<EnteredReview>): void => {
    form.startNext();
    change({ ...entered(), ...next });
  };
  return {
    ...form,
    chooseUser: (userId) => goOn({ userId }),
    setChosen(keys, isChosen) {
      const others = entered().chosen.filter((key) => !keys.includes(key));
      goOn({ chosen: isChosen ? [...others, ...keys] : others });
    },
    keepOnly(openKeys) {
      const open = new Set(openKeys);
      const chosen = entered().chosen.filter((key) => open.has(key));
      if (chosen.length < entered().chosen.length) adjust({ ...entered(), chosen });
    },
  };
}

/** Lives as long as the tab: an answer that comes after the person has left the page is not lost. */
export const reviewForm = createReviewForm({
  storage: openStorage('sessionStorage'),
  send: ({ userId, body }) => sendToServer(fetch, { url: '/api/shortage-reviews', userId, body, answer: recordedSchema }),
  createId: () => crypto.randomUUID(),
});
