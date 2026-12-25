import { randomUUID } from 'node:crypto';

import type { ExactComparison } from './exact-orders.js';
import { type Mapping, mappingOf, parseObjects } from './json.js';
import { LONG_AGO } from './kitchen-api.js';
import type { StatusAnswer } from './status-api.js';
import { amount, type DocumentBody, type DocumentLine, documentOf, list, type Named, type StockApi, text } from './stock-api.js';

export const SUPPLIERS = '/api/suppliers';
export const AGREED_PRICES = '/api/agreed-prices';
export const PURCHASE_ORDERS = '/api/purchase-orders';
export const OFF_AGREEMENT_RECEIPTS = '/api/off-agreement-receipts';

export interface AgreedPriceBody {
  readonly id: string;
  readonly supplierId: string;
  readonly stockItemId: string;
  readonly price: string;
  /** Calendar days, both belong to the term. */
  readonly validFrom: string;
  readonly validTo: string | null;
}
export interface OrderLine {
  readonly stockItemId: string;
  readonly quantity: string;
  /** The price that the person has seen. */
  readonly agreedPriceId: string;
}
export interface OrderBody {
  readonly id: string;
  readonly supplierId: string;
  readonly warehouseId: string;
  readonly lines: readonly OrderLine[];
}
export interface ReceiptBody extends DocumentBody {
  /** Not there for a receipt without an order. */
  readonly purchaseOrderId?: string;
}

export interface ShownPrice {
  readonly id: string;
  readonly stockItemId: string;
  readonly name: string;
  readonly unit: string;
  readonly price: string;
  readonly validFrom: string;
  readonly validTo: string | null;
}
export interface Supplier extends Named {
  readonly prices: readonly ShownPrice[];
}

export interface CamePrice {
  readonly price: string;
  readonly quantity: string;
  readonly priceDifference: string;
}
export interface ShownOrderLine {
  readonly stockItemId: string;
  readonly name: string;
  readonly unit: string;
  readonly quantity: string;
  readonly agreedPrice: string;
  readonly received: string;
  readonly quantityDifference: string | null;
  readonly prices: readonly CamePrice[];
  readonly overpaid: string | null;
}
export interface ShownNotOrdered {
  readonly stockItemId: string;
  readonly name: string;
  readonly unit: string;
  readonly received: string;
  readonly prices: readonly { readonly price: string; readonly quantity: string }[];
}
export interface ShownReceipt {
  readonly documentId: string;
  readonly happenedAt: string;
  readonly userName: string;
}
export interface ShownOrder {
  readonly id: string;
  readonly at: string;
  readonly userName: string;
  readonly supplier: Named;
  readonly warehouse: Named;
  readonly state: string;
  readonly lines: readonly ShownOrderLine[];
  readonly notOrdered: readonly ShownNotOrdered[];
  readonly overpaid: string | null;
  readonly receipts: readonly ShownReceipt[];
}
export interface OffAgreementReceipt extends ShownReceipt {
  readonly warehouseName: string;
  readonly lines: readonly { readonly name: string; readonly unit: string; readonly quantity: string; readonly price: string }[];
}

function objects(source: Mapping, name: string): Mapping[] {
  return parseObjects(JSON.stringify(source[name] ?? null));
}

/** Also tells a field that is missing from one that is null. */
function orNull<T>(source: Mapping, name: string, read: (source: Mapping, name: string) => T): T | null {
  return source[name] === null ? null : read(source, name);
}

function readNamed(source: Mapping, name: string): Named {
  const one = mappingOf(source[name]);
  return { id: text(one, 'id'), name: text(one, 'name') };
}

function readItem(source: Mapping): { stockItemId: string; name: string; unit: string } {
  return { stockItemId: text(source, 'stockItemId'), name: text(source, 'name'), unit: text(source, 'unit') };
}

function readReceipt(source: Mapping): ShownReceipt {
  return { documentId: text(source, 'documentId'), happenedAt: new Date(text(source, 'happenedAt')).toISOString(), userName: text(source, 'userName') };
}

export function readOrder(source: Mapping): ShownOrder {
  return {
    id: text(source, 'id'),
    at: text(source, 'at'),
    userName: text(source, 'userName'),
    supplier: readNamed(source, 'supplier'),
    warehouse: readNamed(source, 'warehouse'),
    state: text(source, 'state'),
    lines: objects(source, 'lines').map((line) => ({
      ...readItem(line),
      quantity: amount(line, 'quantity'),
      agreedPrice: amount(line, 'agreedPrice'),
      received: amount(line, 'received'),
      quantityDifference: orNull(line, 'quantityDifference', amount),
      prices: objects(line, 'prices').map((one) => ({
        price: amount(one, 'price'),
        quantity: amount(one, 'quantity'),
        priceDifference: amount(one, 'priceDifference'),
      })),
      overpaid: orNull(line, 'overpaid', amount),
    })),
    notOrdered: objects(source, 'notOrdered').map((line) => ({
      ...readItem(line),
      received: amount(line, 'received'),
      prices: objects(line, 'prices').map((one) => ({ price: amount(one, 'price'), quantity: amount(one, 'quantity') })),
    })),
    overpaid: orNull(source, 'overpaid', amount),
    receipts: objects(source, 'receipts').map(readReceipt),
  };
}

export function readSupplier(source: Mapping): Supplier {
  return {
    id: text(source, 'id'),
    name: text(source, 'name'),
    prices: objects(source, 'prices').map((price) => ({
      ...readItem(price),
      id: text(price, 'id'),
      price: amount(price, 'price'),
      validFrom: text(price, 'validFrom'),
      validTo: orNull(price, 'validTo', text),
    })),
  };
}

/** What the API has to say about the lines of an order after the counting of the scenario. While it waits nothing is compared. */
export function comparisonOf(order: ShownOrder): ExactComparison {
  const items = order.lines.map(({ stockItemId, received, quantityDifference, prices, overpaid }) => {
    if (quantityDifference === null || overpaid === null) throw new Error(`Nothing is compared for ${stockItemId}`);
    return [stockItemId, { received, quantityDifference, prices, overpaid }] as const;
  });
  const { overpaid } = order;
  if (overpaid === null) throw new Error('There is no sum of the order');
  return {
    items: Object.fromEntries(items),
    notOrdered: Object.fromEntries(order.notOrdered.map(({ stockItemId, received, prices }) => [stockItemId, { received, prices }])),
    overpaid,
  };
}

/** Addresses of ticket 06 of one system. */
export class PurchasesApi {
  readonly #api: StockApi;

  constructor(api: StockApi) {
    this.#api = api;
  }

  /** The calendar day of the group, as the server tells it. */
  async today(): Promise<string> {
    const answer = await this.#api.ask(SUPPLIERS);
    if (answer.status !== 200) throw new Error(`Expected "today", got ${answer.status}: ${JSON.stringify(answer.body)}`);
    return text(mappingOf(answer.body), 'today');
  }

  async suppliers(): Promise<Supplier[]> {
    return list(await this.#api.ask(SUPPLIERS), 'suppliers').map(readSupplier);
  }

  async supplier({ id, name }: Named): Promise<Supplier> {
    const found = (await this.suppliers()).find((one) => one.id === id);
    if (!found) throw new Error(`There is no supplier "${name}"`);
    return found;
  }

  async orders(): Promise<ShownOrder[]> {
    return list(await this.#api.ask(PURCHASE_ORDERS), 'orders').map(readOrder);
  }

  async order({ id }: Pick<Named, 'id'>): Promise<ShownOrder> {
    const { status, body } = await this.#api.ask(`${PURCHASE_ORDERS}/${id}`);
    if (status !== 200) throw new Error(`Expected an order, got ${status}: ${JSON.stringify(body)}`);
    return readOrder(mappingOf(body));
  }

  async offAgreement(): Promise<OffAgreementReceipt[]> {
    return list(await this.#api.ask(OFF_AGREEMENT_RECEIPTS), 'receipts').map((source) => ({
      ...readReceipt(source),
      warehouseName: text(source, 'warehouseName'),
      lines: objects(source, 'lines').map((line) => ({
        name: text(line, 'name'),
        unit: text(line, 'unit'),
        quantity: amount(line, 'quantity'),
        price: amount(line, 'price'),
      })),
    }));
  }

  sendPrice(body: unknown, user: Pick<Named, 'id'> | undefined): Promise<StatusAnswer> {
    return this.#api.post(AGREED_PRICES, body, user);
  }

  sendOrder(body: unknown, user: Pick<Named, 'id'> | undefined): Promise<StatusAnswer> {
    return this.#api.post(PURCHASE_ORDERS, body, user);
  }

  sendReceipt(body: unknown, user: Pick<Named, 'id'> | undefined): Promise<StatusAnswer> {
    return this.#api.send('goods_receipt', body, user);
  }
}

/** A price that has been in force for years and has no end, unless told otherwise. */
export function priceOf(supplier: Named, item: Named, price: string, changes: Partial<AgreedPriceBody> = {}): AgreedPriceBody {
  return { id: randomUUID(), supplierId: supplier.id, stockItemId: item.id, price, validFrom: LONG_AGO, validTo: null, ...changes };
}

export function orderLine(quantity: string, price: Pick<AgreedPriceBody, 'id' | 'stockItemId'>): OrderLine {
  return { stockItemId: price.stockItemId, quantity, agreedPriceId: price.id };
}

export function orderOf(supplier: Named, warehouse: Named, lines: readonly OrderLine[], changes: Partial<OrderBody> = {}): OrderBody {
  return { id: randomUUID(), supplierId: supplier.id, warehouseId: warehouse.id, lines, ...changes };
}

/** A receipt of a minute ago for this order. */
export function receiptFor(
  order: Pick<OrderBody, 'id' | 'warehouseId'>,
  lines: readonly DocumentLine[],
  changes: Partial<ReceiptBody> = {},
): ReceiptBody {
  return { ...documentOf({ id: order.warehouseId, name: '' }, lines), purchaseOrderId: order.id, ...changes };
}
