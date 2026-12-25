import { z } from 'zod';

import { type SendingOutcome, sendToServer } from '../forms/send.ts';
import { createSendingForm, type FormState, type SendingForm } from '../forms/sending-form.ts';
import { openStorage, type TextStorage } from '../lib/storage.ts';
import type { AgreedPrice } from './ask-suppliers.ts';
import { type EnteredOrder, type EnteredOrderLine, enteredOrderSchema, hasOrderContent, orderBodySchema, toOrderBody } from './entered-order.ts';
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

export interface OrderForm extends Omit<Form, 'change' | 'suggest'> {
  readonly choose: (change: Partial<Omit<EnteredOrder, 'lines'>>) => void;
  /** The warehouse to begin with, as long as nothing is written yet. */
  readonly suggestWarehouse: (warehouseId: string) => void;
  readonly changeLine: (key: string, change: Partial<Omit<EnteredOrderLine, 'key'>>) => void;
  readonly addLine: () => void;
  readonly removeLine: (key: string) => void;
  /** Of the last order that was refused because of them. Another object after every such refusal, gone with the next sending. */
  readonly getRefusedPrices: () => RefusedPrices | undefined;
}

export interface OrderFormOptions {
  readonly storage: TextStorage | undefined;
  readonly storageKey: string;
  /** Never rejects. */
  readonly send: (sent: SentOrder) => Promise<SendingOutcome<RecordedOrder>>;
  readonly createId: () => string;
}

/** After an order the person and the warehouse stay. */
export function createOrderForm({ send, ...options }: OrderFormOptions): OrderForm {
  let refusedPrices: RefusedPrices | undefined;
  /** The prices of the last sending. After loading the page again nobody remembers them. */
  let shownPrices: readonly AgreedPrice[] = [];
  const emptyLine = (): EnteredOrderLine => ({ key: options.createId(), stockItemId: '', quantity: '' });
  const { change, suggest, ...form }: Form = createSendingForm({
    ...options,
    async send(sent) {
      refusedPrices = undefined;
      const outcome = await send(sent);
      if (outcome.state === 'refused' && outcome.refusal === 'agreed_price_changed') {
        const { supplierId, lines } = sent.body;
        refusedPrices = {
          supplierId,
          prices: lines.map(({ stockItemId, agreedPriceId }) => ({
            id: agreedPriceId,
            stockItemId,
            price: shownPrices.find(({ id }) => id === agreedPriceId)?.price,
          })),
        };
      }
      return outcome;
    },
    enteredSchema: enteredOrderSchema,
    sentSchema: sentOrderSchema,
    createEmpty: (last) => ({ userId: last?.userId ?? '', warehouseId: last?.warehouseId ?? '', supplierId: '', lines: [emptyLine()] }),
    // Without the clock: an order has no moment of its own, the database tells when it was recorded.
    async prepare(id, entered, { prices }) {
      shownPrices = prices;
      return { sent: { userId: entered.userId, body: toOrderBody(id, entered, prices) } };
    },
  });
  const entered = () => form.getState().entered;
  const changeLines = (lines: EnteredOrderLine[]): void => change({ ...entered(), lines });

  return {
    ...form,
    getRefusedPrices: () => refusedPrices,
    choose: (choice) => change({ ...entered(), ...choice }),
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

export const orderForm = createOrderForm({
  storage: openStorage('sessionStorage'),
  storageKey: 'rms:draft:purchase_order',
  send: ({ userId, body }) => sendToServer(fetch, { url: '/api/purchase-orders', userId, body, answer: recordedSchema }),
  createId: () => crypto.randomUUID(),
});
