import { z } from 'zod';

import { type SendingOutcome, sendToServer } from '../forms/send.ts';
import { personalForms } from '../forms/personal-forms.ts';
import { createSendingForm, type FormOwner, type FormState, type SendingForm } from '../forms/sending-form.ts';
import type { TextStorage } from '../lib/storage.ts';
import { type EnteredPrice, enteredPriceSchema, priceBodySchema, toPriceBody } from './entered-price.ts';

const sentPriceSchema = z.object({ userId: z.string(), body: priceBodySchema });
export type SentPrice = z.infer<typeof sentPriceSchema>;

const recordedSchema = z.object({ id: z.string() });
type RecordedPrice = z.infer<typeof recordedSchema>;

/** What the person sees besides the fields: the day that stands in the field until they touch it. */
interface PriceContext {
  readonly today: string;
}

type Form = SendingForm<EnteredPrice, SentPrice, RecordedPrice, PriceContext>;
export type PriceFormState = FormState<EnteredPrice, SentPrice, RecordedPrice>;

export interface PriceForm extends Omit<Form, 'change' | 'suggest'> {
  readonly choose: (change: Partial<EnteredPrice>) => void;
}

export interface PriceFormOptions extends FormOwner {
  readonly storage: TextStorage | undefined;
  readonly storageKey: string;
  /** Never rejects. */
  readonly send: (sent: SentPrice) => Promise<SendingOutcome<RecordedPrice>>;
  readonly createId: () => string;
}

/** After a price the person and the supplier stay: usually several prices are agreed at once. */
export function createPriceForm(options: PriceFormOptions): PriceForm {
  const { change, suggest: _suggest, ...form }: Form = createSendingForm({
    ...options,
    enteredSchema: enteredPriceSchema,
    sentSchema: sentPriceSchema,
    createEmpty: (last) => ({ userId: last?.userId ?? '', supplierId: last?.supplierId ?? '', stockItemId: '', price: '', validFrom: null, validTo: '' }),
    // Without the clock: a price has days and no moment.
    prepare: async (id, entered, { today }) => ({ sent: { userId: entered.userId, body: toPriceBody(id, entered, today) } }),
  });
  return { ...form, choose: (choice) => change({ ...form.getState().entered, ...choice }) };
}

export const priceFormOf = personalForms((common) =>
  createPriceForm({
    ...common,
    storageKey: 'rms:draft:agreed_price',
    send: ({ userId, body }) => sendToServer(fetch, { url: '/api/agreed-prices', userId, body, answer: recordedSchema }),
  }),
);
