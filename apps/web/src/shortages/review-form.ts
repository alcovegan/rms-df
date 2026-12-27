import { z } from 'zod';

import { type SendingOutcome, sendToServer } from '../forms/send.ts';
import { createSendingForm, type FormState, type SendingForm } from '../forms/sending-form.ts';
import { openStorage, type TextStorage } from '../lib/storage.ts';
import type { Shortage } from './ask-shortages.ts';
import { keyOf } from './chosen-shortages.ts';

const enteredReviewSchema = z.object({
  userId: z.string(),
  /** With the quantity that the person has seen when they chose it. */
  chosen: z.array(z.object({ key: z.string(), quantity: z.string() })),
  /** Keys of those that were chosen until their quantity has changed. Nobody has looked at them again yet. */
  changed: z.array(z.string()),
});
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
  readonly setChosen: (shortages: readonly Shortage[], isChosen: boolean) => void;
  /** A fresh list has come: only what is still open, and as large as the person has seen it, stays chosen. */
  readonly follow: (open: readonly Shortage[]) => void;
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
    createEmpty: (last) => ({ userId: last?.userId ?? '', chosen: [], changed: [] }),
    // The list stays on the page after a recording, and it can go on at once.
    leaveRest: ({ userId }) => ({ userId, chosen: [], changed: [] }),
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
    setChosen(shortages, isChosen) {
      const keys = new Set(shortages.map(keyOf));
      const { chosen, changed } = entered();
      const others = chosen.filter(({ key }) => !keys.has(key));
      const added = isChosen ? shortages.map((one) => ({ key: keyOf(one), quantity: one.quantity })) : [];
      goOn({ chosen: [...others, ...added], changed: changed.filter((key) => !keys.has(key)) });
    },
    follow(open) {
      const quantities = new Map(open.map((one) => [keyOf(one), one.quantity]));
      const { chosen, changed } = entered();
      const kept = chosen.filter(({ key, quantity }) => quantities.get(key) === quantity);
      const lost = chosen.filter((one) => !kept.includes(one)).map(({ key }) => key);
      const marked = [...changed, ...lost].filter((key) => quantities.has(key));
      if (kept.length < chosen.length || marked.length < changed.length) adjust({ ...entered(), chosen: kept, changed: marked });
    },
  };
}

/** Lives as long as the tab: an answer that comes after the person has left the page is not lost. */
export const reviewForm = createReviewForm({
  storage: openStorage('sessionStorage'),
  send: ({ userId, body }) => sendToServer(fetch, { url: '/api/shortage-reviews', userId, body, answer: recordedSchema }),
  createId: () => crypto.randomUUID(),
});
