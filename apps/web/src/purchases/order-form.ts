import { z } from 'zod';

import { type SendingOutcome, sendToServer } from '../forms/send.ts';
import { personalForms } from '../forms/personal-forms.ts';
import { createSendingForm, type FormOwner, type FormState, type SendingForm } from '../forms/sending-form.ts';
import type { TextStorage } from '../lib/storage.ts';
import type { AgreedPrice } from './ask-suppliers.ts';
import { type EnteredOrder, type EnteredOrderLine, enteredOrderSchema, findPriceOf, hasOrderContent, orderBodySchema, toOrderBody } from './entered-order.ts';
import type { RefusedPrices } from './refused-prices.ts';

const sentOrderSchema = z.object({ userId: z.string(), body: orderBodySchema });
export type SentOrder = z.infer<typeof sentOrderSchema>;

const recordedSchema = z.object({ id: z.string() });
type RecordedOrder = z.infer<typeof recordedSchema>;

/** What the page has shown besides the fields: the prices in force of the chosen supplier. */
interface OrderContext {
  readonly prices: readonly AgreedPrice[];
}

type Form = SendingForm<EnteredOrder, SentOrder, RecordedOrder, OrderContext>;
export type OrderFormState = FormState<EnteredOrder, SentOrder, RecordedOrder>;

export interface OrderForm extends Omit<Form, 'change' | 'adjust' | 'suggest'> {
  readonly choose: (change: Partial<Omit<EnteredOrder, 'lines'>>) => void;
  /** The lines stay, and their items show what is agreed with this supplier. */
  readonly chooseSupplier: (supplierId: string, prices: readonly AgreedPrice[]) => void;
  /** Together with the price that the person sees beside it from now on. */
  readonly chooseItem: (key: string, agreed: AgreedPrice) => void;
  /** Once after every refusal because of a price: the page has shown these and has said that something is new. */
  readonly takeNewPrices: (prices: readonly AgreedPrice[]) => void;
  /** The warehouse to begin with, as long as nothing is written yet. */
  readonly suggestWarehouse: (warehouseId: string) => void;
  readonly changeLine: (key: string, change: Partial<Omit<EnteredOrderLine, 'key'>>) => void;
  readonly addLine: () => void;
  readonly removeLine: (key: string) => void;
  /** Of the last order that was refused because of them. Another object after every such refusal, gone with the next sending. */
  readonly getRefusedPrices: () => RefusedPrices | undefined;
}

export interface OrderFormOptions extends FormOwner {
  readonly storage: TextStorage | undefined;
  readonly storageKey: string;
  /** Never rejects. */
  readonly send: (sent: SentOrder) => Promise<SendingOutcome<RecordedOrder>>;
  readonly createId: () => string;
}

/** The line with what the person sees beside it now. */
function showPrice({ seenPrice: _seen, earlierPrice: _earlier, ...line }: EnteredOrderLine, agreed: AgreedPrice | undefined): EnteredOrderLine {
  return agreed ? { ...line, seenPrice: { id: agreed.id, price: agreed.price } } : line;
}

/** After an order the person and the warehouse stay. */
export function createOrderForm({ send, ...options }: OrderFormOptions): OrderForm {
  let refusedPrices: RefusedPrices | undefined;
  let areNewOnesTaken = false;
  const emptyLine = (): EnteredOrderLine => ({ key: options.createId(), stockItemId: '', quantity: '' });
  const { change, adjust, suggest, ...form }: Form = createSendingForm({
    ...options,
    async send(sent) {
      refusedPrices = undefined;
      const outcome = await send(sent);
      if (outcome.state === 'refused' && outcome.refusal === 'agreed_price_changed') {
        const { supplierId, lines } = sent.body;
        refusedPrices = { supplierId, prices: lines.map(({ stockItemId, agreedPriceId }) => ({ id: agreedPriceId, stockItemId })) };
        areNewOnesTaken = false;
      }
      return outcome;
    },
    enteredSchema: enteredOrderSchema,
    sentSchema: sentOrderSchema,
    createEmpty: (last) => ({ userId: last?.userId ?? '', warehouseId: last?.warehouseId ?? '', supplierId: '', lines: [emptyLine()] }),
    // Without the clock: an order has no moment of its own, the database tells when it was recorded.
    prepare: async (id, entered, { prices }) => ({ sent: { userId: entered.userId, body: toOrderBody(id, entered, prices) } }),
  });
  const entered = () => form.getState().entered;
  const changeLines = (lines: EnteredOrderLine[]): void => change({ ...entered(), lines });

  return {
    ...form,
    getRefusedPrices: () => refusedPrices,
    choose: (choice) => change({ ...entered(), ...choice }),
    chooseSupplier: (supplierId, prices) => change({ ...entered(), supplierId, lines: entered().lines.map((line) => showPrice(line, findPriceOf(prices, line.stockItemId))) }),
    chooseItem: (key, agreed) => changeLines(entered().lines.map((line) => (line.key === key ? showPrice({ ...line, stockItemId: agreed.stockItemId }, agreed) : line))),
    takeNewPrices(prices) {
      if (!refusedPrices || areNewOnesTaken || form.getState().phase.name !== 'editing') return;
      areNewOnesTaken = true;
      const lines = entered().lines.map((line) => {
        const agreed = findPriceOf(prices, line.stockItemId);
        if (!agreed || !line.seenPrice || line.seenPrice.id === agreed.id) return line;
        return { ...showPrice(line, agreed), earlierPrice: line.seenPrice.price };
      });
      adjust({ ...entered(), lines });
    },
    suggestWarehouse(warehouseId) {
      if (!hasOrderContent(entered()) && entered().warehouseId !== warehouseId) suggest({ ...entered(), warehouseId });
    },
    changeLine: (key, lineChange) => changeLines(entered().lines.map((line) => (line.key === key ? { ...line, ...lineChange } : line))),
    addLine: () => changeLines([...entered().lines, emptyLine()]),
    removeLine(key) {
      const lines = entered().lines.filter((line) => line.key !== key);
      changeLines(lines.length > 0 ? lines : [emptyLine()]);
    },
  };
}

export const orderFormOf = personalForms((common) =>
  createOrderForm({
    ...common,
    storageKey: 'rms:draft:purchase_order',
    send: ({ userId, body }) => sendToServer(fetch, { url: '/api/purchase-orders', userId, body, answer: recordedSchema }),
  }),
);
