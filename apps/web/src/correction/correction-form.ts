import { z } from 'zod';

import { type SendingOutcome, sendToServer } from '../forms/send.ts';
import { personalForms } from '../forms/personal-forms.ts';
import { createSendingForm, type FormOwner, type FormState, type SendingForm } from '../forms/sending-form.ts';
import { exactNumberSchema } from '../lib/exact-number.ts';
import type { TextStorage } from '../lib/storage.ts';
import { stockRowSchema } from '../stock/ask-stock.ts';
import { recordedWithoutStockSchema } from '../stock/send-document.ts';
import type { PricedDocument } from './ask-document.ts';
import { correctionBodySchema, type EnteredCorrection, enteredCorrectionSchema, toCorrectionBody } from './entered-correction.ts';

const sentCorrectionSchema = z.object({ userId: z.string(), kind: z.enum(['goods_receipt', 'stocktake']), body: correctionBodySchema });
export type SentCorrection = z.infer<typeof sentCorrectionSchema>;

const correctedRowSchema = stockRowSchema.extend({ averagePriceBefore: exactNumberSchema.nullable() });
export type CorrectedRow = z.infer<typeof correctedRowSchema>;
interface RecordedCorrection {
  /** Not there for somebody who does not see the stock. */
  readonly items?: readonly CorrectedRow[] | undefined;
}
const recordedSchema: z.ZodType<RecordedCorrection> = z.union([z.object({ items: z.array(correctedRowSchema) }), recordedWithoutStockSchema]);

/** The document as the person sees it. */
interface CorrectionContext {
  readonly document: PricedDocument;
}

type Form = SendingForm<EnteredCorrection, SentCorrection, RecordedCorrection, CorrectionContext>;
export type CorrectionFormState = FormState<EnteredCorrection, SentCorrection, RecordedCorrection>;

export interface CorrectionForm extends Omit<Form, 'change' | 'suggest'> {
  /** `document`: the one that the person sees while they type. */
  readonly changePrice: (lineNumber: number, price: string, document: PricedDocument) => void;
}

export interface CorrectionFormOptions extends FormOwner {
  readonly storage: TextStorage | undefined;
  readonly storageKey: string;
  /** Never rejects. */
  readonly send: (sent: SentCorrection) => Promise<SendingOutcome<RecordedCorrection>>;
  readonly createId: () => string;
}

export function createCorrectionForm(options: CorrectionFormOptions): CorrectionForm {
  const { change, suggest: _suggest, ...form }: Form = createSendingForm({
    ...options,
    enteredSchema: enteredCorrectionSchema,
    sentSchema: sentCorrectionSchema,
    createEmpty: () => ({ userId: options.owner, version: null, prices: {} }),
    // Without the clock: a correction keeps the moment of its document.
    prepare: async (id, entered, { document }) => ({
      sent: { userId: entered.userId, kind: document.kind, body: toCorrectionBody(id, entered, document) },
    }),
  });
  const entered = () => form.getState().entered;
  return {
    ...form,
    changePrice(lineNumber, price, { version }) {
      const { version: begun, prices } = entered();
      change({ ...entered(), version: begun ?? version, prices: { ...prices, [lineNumber]: price } });
    },
  };
}

const ADDRESSES: Readonly<Record<SentCorrection['kind'], string>> = {
  goods_receipt: '/api/goods-receipts',
  stocktake: '/api/stocktakes',
};

/** Every document has a draft of its own. */
export const correctionFormOf = personalForms((common, documentId: string) =>
  createCorrectionForm({
    ...common,
    storageKey: `rms:draft:correction:${documentId}`,
    send: ({ userId, kind, body }) =>
      sendToServer(fetch, { url: `${ADDRESSES[kind]}/${encodeURIComponent(documentId)}/corrections`, userId, body, answer: recordedSchema }),
  }),
);
