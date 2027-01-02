import { createSendingForm, type FormOwner, type FormPhase as Phase, type FormState as State, type SendingForm } from '../forms/sending-form.ts';
import type { TextStorage } from '../lib/storage.ts';
import type { Order } from '../purchases/ask-orders.ts';
import { readMoment } from './arrival.ts';
import type { ClockAnswer } from './ask-stock.ts';
import { type EnteredDocument, enteredDocumentSchema, type EnteredLine, hasContent, hasNumbers, toDocumentBody } from './entered-document.ts';
import { linesOfOrder, withoutOrder } from './order-lines.ts';
import { type RecordedItems, type SendingOutcome, type SentDocument, sentDocumentSchema } from './send-document.ts';

export type FormPhase = Phase<SentDocument, RecordedItems>;
export type FormState = State<EnteredDocument, SentDocument, RecordedItems>;

export interface DocumentFormOptions extends FormOwner {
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
  /** Another warehouse has other orders: then the chosen one goes. */
  readonly choose: (change: Partial<Pick<EnteredDocument, 'warehouseId' | 'isEarlier' | 'cameAt'>>) => void;
  /** The warehouse to begin with, as long as nothing is written yet. */
  readonly suggestWarehouse: (warehouseId: string) => void;
  readonly changeLine: (key: string, change: Partial<Omit<EnteredLine, 'key'>>) => void;
  readonly addLine: () => void;
  readonly removeLine: (key: string) => void;
  /** Undefined: without an order. What has been typed stays in any case. */
  readonly chooseOrder: (order: Order | undefined) => void;
  /** An empty line for an ordered item that has none. */
  readonly returnLine: (stockItemId: string) => void;
  /**
   * Somebody wants to receive this order. A form in which something else has been typed stays as it is, and the order is
   * postponed. Returns whether the form is about the order now.
   */
  readonly beginOrder: (order: Order) => boolean;
  /** The order that the form had no room for, until the person leaves the page. */
  readonly getPostponedOrder: () => Order | undefined;
  /** Throws the draft away and begins with the postponed order. */
  readonly beginPostponedOrder: () => void;
}

/** The form of a receipt or of an opening balance. After it the person and the warehouse stay. */
export function createDocumentForm({ askClock, ...options }: DocumentFormOptions): DocumentForm {
  let postponedOrder: Order | undefined;
  let leaving: ReturnType<typeof setTimeout> | undefined;
  const emptyLine = (stockItemId = ''): EnteredLine => ({ key: options.createId(), stockItemId, quantity: '', price: '' });
  const { change, suggest, ...form }: Form = createSendingForm({
    ...options,
    enteredSchema: enteredDocumentSchema,
    sentSchema: sentDocumentSchema,
    createEmpty: (last) => ({ userId: options.owner, warehouseId: last?.warehouseId ?? '', lines: [emptyLine()] }),
    async prepare(id, entered) {
      const clock = await askClock();
      if (clock.state !== 'answered') return { trouble: clock.state };
      const { now } = clock.data;
      const happenedAt = (entered.isEarlier && readMoment(entered.cameAt)) || now;
      // The server would forgive five minutes, but nobody can say of goods that they will have come.
      if (Date.parse(happenedAt) > Date.parse(now)) return { aheadOf: now };
      return { sent: { userId: entered.userId, body: toDocumentBody(id, happenedAt, entered) } };
    },
  });
  const entered = () => form.getState().entered;
  const changeLines = (lines: EnteredLine[]): void => change({ ...entered(), lines });
  /** A form always has a line. */
  const orEmptyLine = (lines: EnteredLine[]): EnteredLine[] => (lines.length > 0 ? lines : [emptyLine()]);
  const withOrder = ({ lines, knownReceiptIds: _known, ...rest }: EnteredDocument, order: Order | undefined): EnteredDocument => ({
    ...rest,
    purchaseOrderId: order?.id ?? '',
    ...(order && { knownReceiptIds: order.receipts.map(({ documentId }) => documentId) }),
    lines: orEmptyLine(order ? linesOfOrder(lines, order, emptyLine) : withoutOrder(lines)),
  });
  const fillWith = (order: Order): void => {
    postponedOrder = undefined;
    // A moment that was chosen before was not meant for these goods.
    change(withOrder({ ...entered(), warehouseId: order.warehouse.id, isEarlier: false, cameAt: '' }, order));
  };

  return {
    ...form,
    forget() {
      postponedOrder = undefined;
      form.forget();
    },
    open() {
      clearTimeout(leaving);
      const leave = form.open();
      return () => {
        // Not at once, for the same reason as in the form itself.
        leaving = setTimeout(() => (postponedOrder = undefined));
        leave();
      };
    },
    async send() {
      const { isEarlier, cameAt } = entered();
      // Never a receipt of now instead.
      if (form.getState().phase.name === 'editing' && isEarlier && readMoment(cameAt) === undefined) return;
      await form.send();
    },
    choose(choice) {
      const isMoved = choice.warehouseId !== undefined && choice.warehouseId !== entered().warehouseId;
      const next = { ...entered(), ...choice };
      change(isMoved && next.purchaseOrderId ? withOrder(next, undefined) : next);
    },
    suggestWarehouse(warehouseId) {
      const { lines, warehouseId: chosen, purchaseOrderId } = entered();
      if (!purchaseOrderId && !lines.some(hasContent) && chosen !== warehouseId) suggest({ ...entered(), warehouseId });
    },
    changeLine: (key, lineChange) => changeLines(entered().lines.map((line) => (line.key === key ? { ...line, ...lineChange } : line))),
    addLine: () => changeLines([...entered().lines, emptyLine()]),
    removeLine: (key) => changeLines(orEmptyLine(entered().lines.filter((line) => line.key !== key))),
    chooseOrder: (order) => change(withOrder(entered(), order)),
    returnLine: (stockItemId) => changeLines([...entered().lines, { ...emptyLine(stockItemId), isOrdered: true }]),
    beginOrder(order) {
      const { lines, purchaseOrderId } = entered();
      if (purchaseOrderId === order.id) return true;
      const isDraft = lines.some((line) => hasNumbers(line) || (!purchaseOrderId && line.stockItemId !== ''));
      if (isDraft || form.getState().phase.name !== 'editing') {
        postponedOrder = order;
        return false;
      }
      fillWith(order);
      return true;
    },
    getPostponedOrder: () => postponedOrder,
    beginPostponedOrder() {
      const order = postponedOrder;
      if (!order || form.getState().phase.name !== 'editing') return;
      form.clear();
      fillWith(order);
    },
  };
}
