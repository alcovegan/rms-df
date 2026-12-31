import { z } from 'zod';

import { readStored, type TextStorage, writeStored } from '../lib/storage.ts';
import type { Refusal, SendingOutcome, Shortage, Trouble } from './send.ts';

export type FormPhase<Sent, Answer> =
  /**
   * After a refusal it is certainly not recorded, so it can be changed. `trouble`: it has not even been sent, because
   * nobody has told the time for it.
   */
  | {
      readonly name: 'editing';
      readonly refusal?: Refusal;
      /** Only of the refusal `not_enough`. */
      readonly shortages?: readonly Shortage[] | undefined;
      /** Only of the refusal `name_taken`. */
      readonly field?: string | undefined;
      readonly trouble?: Trouble;
      /** Nor has it been sent if it would have happened later than this, which was the time of the server. */
      readonly aheadOf?: string;
    }
  | { readonly name: 'sending' }
  /** Nobody knows whether it is recorded. It may only be repeated as it was. */
  | { readonly name: 'unknown'; readonly trouble?: Trouble }
  | ({ readonly name: 'recorded'; readonly sent: Sent } & Answer);

export interface FormState<Entered, Sent, Answer> {
  readonly entered: Entered;
  readonly phase: FormPhase<Sent, Answer>;
}

/** Ready to leave, or the reason why it cannot. */
export type Prepared<Sent> =
  | { readonly sent: Sent; readonly trouble?: undefined; readonly aheadOf?: undefined }
  | { readonly sent?: undefined; readonly trouble: Trouble; readonly aheadOf?: undefined }
  /** See `aheadOf` of the phase. */
  | { readonly sent?: undefined; readonly trouble?: undefined; readonly aheadOf: string };

export interface SendingFormOptions<Entered, Sent, Answer, Context> {
  readonly storage: TextStorage | undefined;
  readonly storageKey: string;
  readonly enteredSchema: z.ZodType<Entered>;
  readonly sentSchema: z.ZodType<Sent>;
  /** What a new form begins with. Something of the last one may stay, for example the person. */
  readonly createEmpty: (last: Entered | undefined) => Entered;
  /**
   * Only for a form that is recorded in parts: what stays in it after this part. It is kept like everything else that was
   * typed, and so is what is left after emptying the form.
   */
  readonly leaveRest?: (entered: Entered, sent: Sent) => Entered;
  /** Puts together what is sent, once for every id. Never rejects. */
  readonly prepare: (id: string, entered: Entered, context: Context) => Promise<Prepared<Sent>>;
  /** Never rejects. */
  readonly send: (sent: Sent) => Promise<SendingOutcome<Answer>>;
  readonly createId: () => string;
}

export interface SendingForm<Entered, Sent, Answer, Context> {
  readonly getState: () => FormState<Entered, Sent, Answer>;
  readonly subscribe: (onChange: () => void) => () => void;
  /** Somebody looks at the form. The returned function tells that they have left. */
  readonly open: () => () => void;
  /** Only while it can be edited. */
  readonly change: (entered: Entered) => void;
  /** The page itself writes something down. What it says about the last refusal stays. Only while it can be edited. */
  readonly adjust: (entered: Entered) => void;
  /** A change that nobody has asked for. The form that a person has just emptied stays as they see it. */
  readonly suggest: (entered: Entered) => void;
  /**
   * Sends it, or repeats the one whose fate is not known. The caller has looked for mistakes before. `context`: what the
   * person sees on the page besides the fields.
   */
  readonly send: (context: Context) => Promise<void>;
  /** The same values under another id: this one is taken by something else. */
  readonly startAnother: () => void;
  /** Throws away a draft that is not needed. Impossible while its fate is unknown. */
  readonly clear: () => void;
  /** An empty form after a recorded one. */
  readonly startNext: () => void;
}

/** Survives leaving the page and loading it again. A duplicated tab gets a copy, together with the id. */
interface Draft<Entered, Sent> {
  readonly id: string;
  readonly entered: Entered;
  /** There from the first sending until a clear answer. */
  readonly sent?: Sent | undefined;
}

/**
 * A form that records something exactly once, whatever happens to the answer. It lives as long as the tab: an answer that
 * comes after the person has left the page is not lost.
 */
export function createSendingForm<Entered, Sent, Answer extends object, Context>(
  options: SendingFormOptions<Entered, Sent, Answer, Context>,
): SendingForm<Entered, Sent, Answer, Context> {
  type State = FormState<Entered, Sent, Answer>;
  const { storage, storageKey, enteredSchema, sentSchema, createEmpty, leaveRest, createId } = options;
  const draftSchema: z.ZodType<Draft<Entered, Sent>> = z.object({ id: z.string(), entered: enteredSchema, sent: sentSchema.optional() });

  let draft: Draft<Entered, Sent> = readStored(storage, storageKey, draftSchema) ?? { id: createId(), entered: createEmpty(undefined) };
  let state: State = { entered: draft.entered, phase: { name: draft.sent ? 'unknown' : 'editing' } };
  let leaving: ReturnType<typeof setTimeout> | undefined;
  /** Emptied by the person, who still sees what has stayed in it: no suggestion must replace that before they leave. */
  let isJustEmptied = false;
  const listeners = new Set<() => void>();

  const show = (phase: State['phase']): void => {
    state = { entered: draft.entered, phase };
    for (const listener of listeners) listener();
  };
  const keep = (next: Draft<Entered, Sent>): void => {
    draft = next;
    writeStored(storage, storageKey, draft);
  };

  const change = (entered: Entered): void => {
    const { phase } = state;
    if (phase.name !== 'editing') return;
    keep({ ...draft, entered });
    // Another content does not free the id. The other refusals may be about what has just been corrected.
    show(phase.refusal === 'recorded_differently' ? phase : { name: 'editing' });
  };

  const begin = (entered: Entered): void => {
    draft = { id: createId(), entered };
    writeStored(storage, storageKey, leaveRest && draft);
  };

  const startNext = (): void => {
    // With a rest it has begun already, right after the recording.
    if (!leaveRest) begin(createEmpty(draft.entered));
    show({ name: 'editing' });
  };

  const settle = (sent: Sent, outcome: SendingOutcome<Answer>): void => {
    if (outcome.state === 'unknown') {
      show({ name: 'unknown', trouble: outcome.trouble });
      return;
    }
    const { sent: _settled, ...rest } = draft;
    if (outcome.state === 'refused') {
      keep(rest);
      show({ name: 'editing', refusal: outcome.refusal, shortages: outcome.shortages, ...(outcome.field !== undefined && { field: outcome.field }) });
      return;
    }
    if (leaveRest) begin(leaveRest(draft.entered, sent));
    else {
      draft = rest;
      writeStored(storage, storageKey, undefined);
    }
    show({ ...outcome, name: 'recorded', sent });
  };

  return {
    getState: () => state,
    subscribe(onChange) {
      listeners.add(onChange);
      return () => void listeners.delete(onChange);
    },
    open() {
      clearTimeout(leaving);
      return () => {
        isJustEmptied = false;
        // The result has been seen. Not at once: React opens every page twice while the interface is being developed.
        leaving = setTimeout(() => {
          if (state.phase.name === 'recorded') startNext();
        });
      };
    },
    change,
    adjust(entered) {
      const { phase } = state;
      if (phase.name !== 'editing') return;
      keep({ ...draft, entered });
      show(phase);
    },
    suggest(entered) {
      if (!isJustEmptied) change(entered);
    },
    async send(context) {
      const { phase } = state;
      if (phase.name !== 'editing' && phase.name !== 'unknown') return;
      // At once, before anything slow: the second one of two quick taps finds the form busy.
      show({ name: 'sending' });
      let { sent } = draft;
      if (!sent) {
        const prepared = await options.prepare(draft.id, draft.entered, context);
        if (prepared.trouble !== undefined) {
          show({ name: 'editing', trouble: prepared.trouble });
          return;
        }
        if (prepared.aheadOf !== undefined) {
          show({ name: 'editing', aheadOf: prepared.aheadOf });
          return;
        }
        ({ sent } = prepared);
        // Before it leaves: the page may be closed at any moment after that.
        keep({ ...draft, sent });
      }
      settle(sent, await options.send(sent));
    },
    startAnother() {
      if (state.phase.name !== 'editing') return;
      keep({ ...draft, id: createId() });
      show({ name: 'editing' });
    },
    clear() {
      if (state.phase.name !== 'editing') return;
      isJustEmptied = true;
      begin(createEmpty(draft.entered));
      show({ name: 'editing' });
    },
    startNext() {
      if (state.phase.name === 'recorded') startNext();
    },
  };
}
