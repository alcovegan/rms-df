import { z } from 'zod';

import { readStored, type TextStorage, writeStored } from '../lib/storage.ts';
import type { ClockAnswer, StockRow } from './ask-stock.ts';
import { type EnteredDocument, enteredDocumentSchema, type EnteredLine, hasContent, toDocumentBody } from './entered-document.ts';
import { type Refusal, type SendingOutcome, type SentDocument, sentDocumentSchema, type Trouble } from './send-document.ts';

export type FormPhase =
  /**
   * After a refusal the document is certainly not recorded, so it can be changed. `trouble`: it has not even been sent,
   * because nobody has told the time for it.
   */
  | { readonly name: 'editing'; readonly refusal?: Refusal; readonly trouble?: Trouble }
  | { readonly name: 'sending' }
  /** Nobody knows whether the document is recorded. It may only be repeated as it was. */
  | { readonly name: 'unknown'; readonly trouble?: Trouble }
  | { readonly name: 'recorded'; readonly sent: SentDocument; readonly items: readonly StockRow[] };

export interface FormState {
  readonly entered: EnteredDocument;
  readonly phase: FormPhase;
}

/** Survives leaving the page and loading it again. A duplicated tab gets a copy, together with the id. */
const draftSchema = z.object({
  id: z.string(),
  entered: enteredDocumentSchema,
  /** There from the first sending until a clear answer. */
  sent: sentDocumentSchema.optional(),
});
type Draft = z.infer<typeof draftSchema>;

export interface DocumentFormOptions {
  readonly storage: TextStorage | undefined;
  readonly storageKey: string;
  /** Never rejects. */
  readonly send: (sent: SentDocument) => Promise<SendingOutcome>;
  /** Never rejects. */
  readonly askClock: () => Promise<ClockAnswer>;
  readonly createId: () => string;
}

export interface DocumentForm {
  readonly getState: () => FormState;
  readonly subscribe: (onChange: () => void) => () => void;
  /** Somebody looks at the form. The returned function tells that they have left. */
  readonly open: () => () => void;
  readonly choose: (change: Partial<Pick<EnteredDocument, 'userId' | 'warehouseId'>>) => void;
  /** The warehouse to begin with, as long as nothing is written yet. */
  readonly suggestWarehouse: (warehouseId: string) => void;
  readonly changeLine: (key: string, change: Partial<Omit<EnteredLine, 'key'>>) => void;
  readonly addLine: () => void;
  readonly removeLine: (key: string) => void;
  /** Sends the document, or repeats the one whose fate is not known. The caller has looked for mistakes before. */
  readonly send: () => Promise<void>;
  /** The same values as another document: the id is taken by something else. */
  readonly startAnother: () => void;
  /** Throws away a draft that is not needed. The person and the warehouse stay. Impossible while its fate is unknown. */
  readonly clear: () => void;
  /** An empty form after a recorded document. */
  readonly startNext: () => void;
}

/** One form lives as long as the tab. An answer that comes after the person has left the page is not lost. */
export function createDocumentForm(options: DocumentFormOptions): DocumentForm {
  const { storage, storageKey, createId } = options;
  const emptyLine = (): EnteredLine => ({ key: createId(), stockItemId: '', quantity: '', price: '' });

  let draft: Draft = readStored(storage, storageKey, draftSchema) ?? {
    id: createId(),
    entered: { userId: '', warehouseId: '', lines: [emptyLine()] },
  };
  let state: FormState = { entered: draft.entered, phase: { name: draft.sent ? 'unknown' : 'editing' } };
  let leaving: ReturnType<typeof setTimeout> | undefined;
  /** Emptied by the person, who still sees the warehouse in it: a suggestion must not replace it before they leave. */
  let isWarehouseKept = false;
  const listeners = new Set<() => void>();

  const show = (phase: FormPhase): void => {
    state = { entered: draft.entered, phase };
    for (const listener of listeners) listener();
  };
  const keep = (next: Draft): void => {
    draft = next;
    writeStored(storage, storageKey, draft);
  };

  const change = (entered: EnteredDocument): void => {
    const { phase } = state;
    if (phase.name !== 'editing') return;
    keep({ ...draft, entered });
    // Another content does not free the id. The other refusals may be about what has just been corrected.
    show(phase.refusal === 'recorded_differently' ? phase : { name: 'editing' });
  };
  const changeLines = (lines: EnteredLine[]): void => change({ ...draft.entered, lines });

  const startNext = (): void => {
    const { userId, warehouseId } = draft.entered;
    draft = { id: createId(), entered: { userId, warehouseId, lines: [emptyLine()] } };
    writeStored(storage, storageKey, undefined);
    show({ name: 'editing' });
  };

  const settle = (sent: SentDocument, outcome: SendingOutcome): void => {
    if (outcome.state === 'unknown') {
      show({ name: 'unknown', trouble: outcome.trouble });
      return;
    }
    const { sent: _settled, ...rest } = draft;
    if (outcome.state === 'refused') {
      keep(rest);
      show({ name: 'editing', refusal: outcome.refusal });
      return;
    }
    draft = rest;
    writeStored(storage, storageKey, undefined);
    show({ name: 'recorded', sent, items: outcome.items });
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
        isWarehouseKept = false;
        // The result has been seen. Not at once: React opens every page twice while the interface is being developed.
        leaving = setTimeout(() => {
          if (state.phase.name === 'recorded') startNext();
        });
      };
    },
    choose: (choice) => change({ ...draft.entered, ...choice }),
    suggestWarehouse(warehouseId) {
      if (isWarehouseKept || draft.entered.lines.some(hasContent) || draft.entered.warehouseId === warehouseId) return;
      change({ ...draft.entered, warehouseId });
    },
    changeLine: (key, lineChange) =>
      changeLines(draft.entered.lines.map((line) => (line.key === key ? { ...line, ...lineChange } : line))),
    addLine: () => changeLines([...draft.entered.lines, emptyLine()]),
    removeLine(key) {
      const lines = draft.entered.lines.filter((line) => line.key !== key);
      changeLines(lines.length > 0 ? lines : [emptyLine()]);
    },
    async send() {
      const { phase } = state;
      if (phase.name !== 'editing' && phase.name !== 'unknown') return;
      // At once, before anything slow: the second one of two quick taps finds the form busy.
      show({ name: 'sending' });
      let { sent } = draft;
      if (!sent) {
        const clock = await options.askClock();
        if (clock.state !== 'answered') {
          show({ name: 'editing', trouble: clock.state });
          return;
        }
        sent = { userId: draft.entered.userId, body: toDocumentBody(draft.id, clock.data.now, draft.entered) };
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
      isWarehouseKept = true;
      startNext();
    },
    startNext() {
      if (state.phase.name === 'recorded') startNext();
    },
  };
}
