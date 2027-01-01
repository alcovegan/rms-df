import { decimal, sumOf } from '@rms/domain';
import { z } from 'zod';

import { type SendingOutcome, sendToServer } from '../forms/send.ts';
import { createSendingForm, type FormOwner, type FormState, type SendingForm } from '../forms/sending-form.ts';
import { type ExactNumber, exactNumberSchema } from '../lib/exact-number.ts';
import type { TextStorage } from '../lib/storage.ts';
import type { ClockAnswer } from '../stock/ask-stock.ts';
import { stockRowSchema } from '../stock/ask-stock.ts';
import { differenceSchema, type SheetItem, type ShownCount } from './ask-count.ts';
import { type EnteredCount, enteredCountSchema, type SentCount, sentCountSchema, toCountBody, withoutQuantities, withoutSent, withQuantity } from './entered-count.ts';

const recordedSchema = z.object({ items: z.array(stockRowSchema.extend(differenceSchema.shape)) });
/** The counted items right after the count, and what the books had said. */
export type RecordedCount = z.infer<typeof recordedSchema>;

/** Never rejects. */
export function sendCount(request: typeof fetch, { userId, body }: SentCount): Promise<SendingOutcome<RecordedCount>> {
  return sendToServer<RecordedCount>(request, { url: '/api/stock-counts', userId, body, answer: recordedSchema });
}

/** What the person sees beside the fields. */
export interface CountContext {
  readonly userName: string;
  readonly warehouseName: string;
  /** What is to be sent. */
  readonly counted: readonly SheetItem[];
  /** More was counted than goes at once. */
  readonly isPart: boolean;
}

export interface CountFormOptions extends FormOwner {
  readonly storage: TextStorage | undefined;
  /** Never rejects. */
  readonly send: (sent: SentCount) => Promise<SendingOutcome<RecordedCount>>;
  /** Never rejects. */
  readonly askClock: () => Promise<ClockAnswer>;
  readonly createId: () => string;
}

export type CountFormState = FormState<EnteredCount, SentCount, RecordedCount>;

export interface CountForm extends Pick<SendingForm<EnteredCount, SentCount, RecordedCount, CountContext>, 'getState' | 'subscribe' | 'open' | 'send' | 'startAnother' | 'clear'> {
  readonly chooseUser: (userId: string) => void;
  readonly chooseWarehouse: (warehouseId: string) => void;
  /** The warehouse that was looked at last, once for every visit: what was typed for another one waits there. */
  readonly suggestWarehouse: (warehouseId: string) => void;
  readonly changeQuantity: (stockItemId: string, text: string) => void;
}

export function createCountForm({ askClock, ...options }: CountFormOptions): CountForm {
  let isSuggestionTaken = false;
  const form: SendingForm<EnteredCount, SentCount, RecordedCount, CountContext> = createSendingForm({
    ...options,
    storageKey: 'rms:draft:stock_count',
    enteredSchema: enteredCountSchema,
    sentSchema: sentCountSchema,
    createEmpty: (last): EnteredCount => (last ? withoutQuantities(last) : { userId: '', warehouseId: '', quantities: {}, parts: {} }),
    leaveRest: withoutSent,
    // Also what waits for another warehouse: emptying the form would leave that.
    isWritten: ({ quantities }) => Object.keys(quantities).length > 0,
    async prepare(id, entered, { counted, ...about }) {
      // The moment of a count is the moment of sending.
      const clock = await askClock();
      if (clock.state !== 'answered') return { trouble: clock.state };
      return { sent: { ...about, userId: entered.userId, body: toCountBody(id, clock.data.now, entered, counted) } };
    },
  });
  const entered = () => form.getState().entered;
  const { getState, subscribe, send, startAnother, clear } = form;
  return {
    getState,
    subscribe,
    send,
    startAnother,
    clear,
    open() {
      isSuggestionTaken = false;
      return form.open();
    },
    chooseUser: (userId) => form.change({ ...entered(), userId }),
    chooseWarehouse: (warehouseId) => form.change({ ...entered(), warehouseId }),
    suggestWarehouse(warehouseId) {
      if (isSuggestionTaken) return;
      isSuggestionTaken = true;
      if (entered().warehouseId !== warehouseId) form.change({ ...entered(), warehouseId });
    },
    changeQuantity: (stockItemId, text) => form.change(withQuantity(entered(), stockItemId, text)),
  };
}

function sumAbove(costs: readonly ExactNumber[], sign: '1' | '-1'): ExactNumber {
  const amounts = costs.map((cost) => decimal(cost).times(sign)).filter((amount) => amount.isMoreThan('0'));
  return sumOf(amounts).toString() as ExactNumber;
}

/** The result as its own address would show it right now, so that nobody has to wait for one more answer. */
export function toShownCount({ userName, warehouseName, body }: SentCount, { items }: RecordedCount): ShownCount {
  const costs = items.map(({ costDifference }) => costDifference);
  // The quantity in the answer is the stock of now: something from after the count may be in it already.
  const counted = new Map(body.lines.map(({ stockItemId, quantity }) => [stockItemId, exactNumberSchema.parse(quantity)]));
  return {
    userName,
    warehouseId: body.warehouseId,
    warehouseName,
    happenedAt: body.happenedAt,
    lines: items.map(({ stockItemId, name, unit, kind, quantity, bookQuantity, quantityDifference, costDifference }) => {
      const difference = { bookQuantity, quantityDifference, costDifference };
      return { stockItemId, name, unit, kind, counted: counted.get(stockItemId) ?? quantity, ...difference, atRecording: difference };
    }),
    shortageCost: sumAbove(costs, '-1'),
    surplusCost: sumAbove(costs, '1'),
  };
}
