import { createSendingForm, type FormPhase as Phase, type FormState as State, type SendingForm } from '../forms/sending-form.ts';
import type { TextStorage } from '../lib/storage.ts';
import type { ClockAnswer } from './ask-stock.ts';
import { type EnteredDocument, enteredDocumentSchema, type EnteredLine, hasContent, toDocumentBody } from './entered-document.ts';
import { type RecordedItems, type SendingOutcome, type SentDocument, sentDocumentSchema } from './send-document.ts';

export type FormPhase = Phase<SentDocument, RecordedItems>;
export type FormState = State<EnteredDocument, SentDocument, RecordedItems>;

export interface DocumentFormOptions {
  readonly storage: TextStorage | undefined;
  readonly storageKey: string;
  /** Never rejects. */
  readonly send: (sent: SentDocument) => Promise<SendingOutcome>;
  /** Never rejects. */
  readonly askClock: () => Promise<ClockAnswer>;
  readonly createId: () => string;
}

type Form = SendingForm<EnteredDocument, SentDocument, RecordedItems, void>;

export interface DocumentForm extends Omit<Form, 'change' | 'suggest'> {
  readonly choose: (change: Partial<Pick<EnteredDocument, 'userId' | 'warehouseId'>>) => void;
  /** The warehouse to begin with, as long as nothing is written yet. */
  readonly suggestWarehouse: (warehouseId: string) => void;
  readonly changeLine: (key: string, change: Partial<Omit<EnteredLine, 'key'>>) => void;
  readonly addLine: () => void;
  readonly removeLine: (key: string) => void;
}

/** The form of a receipt or of an opening balance. After it the person and the warehouse stay. */
export function createDocumentForm({ askClock, ...options }: DocumentFormOptions): DocumentForm {
  const emptyLine = (): EnteredLine => ({ key: options.createId(), stockItemId: '', quantity: '', price: '' });
  const { change, suggest, ...form }: Form = createSendingForm({
    ...options,
    enteredSchema: enteredDocumentSchema,
    sentSchema: sentDocumentSchema,
    createEmpty: (last) => ({ userId: last?.userId ?? '', warehouseId: last?.warehouseId ?? '', lines: [emptyLine()] }),
    async prepare(id, entered) {
      const clock = await askClock();
      if (clock.state !== 'answered') return { trouble: clock.state };
      return { sent: { userId: entered.userId, body: toDocumentBody(id, clock.data.now, entered) } };
    },
  });
  const entered = () => form.getState().entered;
  const changeLines = (lines: EnteredLine[]): void => change({ ...entered(), lines });

  return {
    ...form,
    choose: (choice) => change({ ...entered(), ...choice }),
    suggestWarehouse(warehouseId) {
      const { lines, warehouseId: chosen } = entered();
      if (!lines.some(hasContent) && chosen !== warehouseId) suggest({ ...entered(), warehouseId });
    },
    changeLine: (key, lineChange) => changeLines(entered().lines.map((line) => (line.key === key ? { ...line, ...lineChange } : line))),
    addLine: () => changeLines([...entered().lines, emptyLine()]),
    removeLine(key) {
      const lines = entered().lines.filter((line) => line.key !== key);
      changeLines(lines.length > 0 ? lines : [emptyLine()]);
    },
  };
}
