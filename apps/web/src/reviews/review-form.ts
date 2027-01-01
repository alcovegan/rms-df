import { z } from 'zod';

import type { SendingOutcome } from '../forms/send.ts';
import { createSendingForm, type FormOwner, type FormState, type SendingForm } from '../forms/sending-form.ts';
import type { TextStorage } from '../lib/storage.ts';

/** What of a thing has to stay as it was, so that somebody who has chosen it has still seen it: texts of the server by name. */
export type SeenFacts = Readonly<Record<string, string>>;

interface EnteredReview<Seen extends SeenFacts> {
  readonly userId: string;
  /** As the person has seen them when they chose them. */
  readonly chosen: readonly (Seen & { readonly key: string })[];
  /** Keys of those that were chosen until they have changed. Nobody has looked at them again yet. */
  readonly changed: readonly string[];
}

export interface SentReview<Body> {
  readonly userId: string;
  readonly body: Body;
}

export const recordedReviewSchema = z.object({ id: z.string() });
export type RecordedReview = z.infer<typeof recordedReviewSchema>;

type Form<One, Seen extends SeenFacts, Body> = SendingForm<EnteredReview<Seen>, SentReview<Body>, RecordedReview, readonly One[]>;
export type ReviewFormState<Seen extends SeenFacts, Body> = FormState<EnteredReview<Seen>, SentReview<Body>, RecordedReview>;

export interface ReviewForm<One, Seen extends SeenFacts, Body> extends Omit<Form<One, Seen, Body>, 'change' | 'suggest' | 'adjust'> {
  readonly chooseUser: (userId: string) => void;
  readonly setChosen: (some: readonly One[], isChosen: boolean) => void;
  /** A fresh list has come: only what is still open, and as the person has seen it, stays chosen. */
  readonly follow: (open: readonly One[]) => void;
}

export interface ReviewFormOptions<Body> extends FormOwner {
  readonly storage: TextStorage | undefined;
  /** Never rejects. */
  readonly send: (sent: SentReview<Body>) => Promise<SendingOutcome<RecordedReview>>;
  readonly createId: () => string;
}

/** What is reviewed: shortages or goods that have become dearer. */
export interface ReviewedKind<One, Seen extends SeenFacts, Body> {
  readonly storageKey: string;
  /** Stays the same while the thing changes. */
  readonly keyOf: (one: One) => string;
  readonly seenSchema: z.ZodType<Seen>;
  readonly seenOf: (one: One) => Seen;
  readonly bodySchema: z.ZodType<Body>;
  readonly toBody: (id: string, chosen: readonly One[]) => Body;
}

/** The form of a page on which a person chooses what they have looked at. */
export function createReviewFormOf<One, Seen extends SeenFacts, Body>(
  { storageKey, keyOf, seenSchema, seenOf, bodySchema, toBody }: ReviewedKind<One, Seen, Body>,
  options: ReviewFormOptions<Body>,
): ReviewForm<One, Seen, Body> {
  const { change, suggest: _suggest, adjust, ...form }: Form<One, Seen, Body> = createSendingForm({
    ...options,
    storageKey,
    enteredSchema: z.object({
      userId: z.string(),
      // An earlier version of the page may have remembered less of them. Then nothing is chosen, but what was sent is not lost.
      chosen: z.array(z.intersection(seenSchema, z.object({ key: z.string() }))).catch([]),
      changed: z.array(z.string()),
    }),
    sentSchema: z.object({ userId: z.string(), body: bodySchema }),
    createEmpty: (last): EnteredReview<Seen> => ({ userId: last?.userId ?? '', chosen: [], changed: [] }),
    // The list stays on the page after a recording, and it can go on at once.
    leaveRest: ({ userId }): EnteredReview<Seen> => ({ userId, chosen: [], changed: [] }),
    // Without the clock: nobody is asked when they have looked at something.
    prepare: async (id, { userId }, chosen: readonly One[]) => ({ sent: { userId, body: toBody(id, chosen) } }),
  });
  const entered = () => form.getState().entered;
  /** Whoever touches the form after a recording goes on with the next review. */
  const goOn = (next: Partial<EnteredReview<Seen>>): void => {
    form.startNext();
    change({ ...entered(), ...next });
  };
  const isAsSeen = (seen: SeenFacts, now: One | undefined): boolean => now !== undefined && Object.entries(seenOf(now)).every(([name, text]) => seen[name] === text);
  return {
    ...form,
    chooseUser: (userId) => goOn({ userId }),
    setChosen(some, isChosen) {
      const keys = new Set(some.map(keyOf));
      const { chosen, changed } = entered();
      const others = chosen.filter(({ key }) => !keys.has(key));
      const added = isChosen ? some.map((one) => ({ ...seenOf(one), key: keyOf(one) })) : [];
      goOn({ chosen: [...others, ...added], changed: changed.filter((key) => !keys.has(key)) });
    },
    follow(open) {
      const byKey = new Map(open.map((one) => [keyOf(one), one]));
      const { chosen, changed } = entered();
      const kept = chosen.filter((one) => isAsSeen(one, byKey.get(one.key)));
      const lost = chosen.filter((one) => !kept.includes(one)).map(({ key }) => key);
      const marked = [...changed, ...lost].filter((key) => byKey.has(key));
      if (kept.length < chosen.length || marked.length < changed.length) adjust({ ...entered(), chosen: kept, changed: marked });
    },
  };
}
