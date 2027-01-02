import { compareWithOrder, decimal, type PricedQuantity } from '@rms/domain';

import type { Unit } from '../database/schema.ts';

interface NamedLine {
  readonly stockItemId: string;
  readonly name: string;
  readonly unit: Unit;
}

/** A line of an order as the database has it. The numbers are texts. */
export interface StoredOrderLine extends NamedLine {
  readonly quantity: string;
  readonly agreedPrice: string;
}

/** A receipt of an order in its version in force. */
export interface StoredReceipt {
  readonly documentId: string;
  readonly happenedAt: Date;
  /** Decides between receipts of the same moment. */
  readonly recordingOrder: number;
  /** Who has received the goods, also after somebody else has corrected a price. */
  readonly userName: string;
  /** In the order of their numbers. */
  readonly lines: readonly (NamedLine & { readonly quantity: string; readonly price: string })[];
}

interface OrderFacts {
  readonly id: string;
  /** When it was recorded, ISO 8601 in UTC. */
  readonly at: string;
  readonly userName: string;
  readonly supplier: { readonly id: string; readonly name: string };
  /** `venueId`: null for a warehouse of the whole group. The server always tells it. */
  readonly warehouse: { readonly id: string; readonly name: string; readonly venueId?: string | null };
}

export interface StoredOrder extends OrderFacts {
  readonly lines: readonly StoredOrderLine[];
  /** In any order. */
  readonly receipts: readonly StoredReceipt[];
}

interface PaidPrice {
  readonly price: string;
  readonly quantity: string;
}

/** An order against everything that has come for it. Exact numbers as text. */
export interface ShownOrder extends OrderFacts {
  /** `waiting`: nothing has come yet, so nothing is compared either. */
  readonly state: 'waiting' | 'received';
  /** As they were ordered. */
  readonly lines: (NamedLine & {
    readonly quantity: string;
    readonly agreedPrice: string;
    readonly received: string;
    readonly quantityDifference: string | null;
    readonly prices: (PaidPrice & { readonly priceDifference: string })[];
    readonly overpaid: string | null;
  })[];
  readonly notOrdered: (NamedLine & { readonly received: string; readonly prices: PaidPrice[] })[];
  readonly overpaid: string | null;
  /** In the order in which the goods came. */
  readonly receipts: { readonly documentId: string; readonly happenedAt: string; readonly userName: string }[];
}

function toPricedQuantity({ stockItemId, quantity }: StoredOrderLine | StoredReceipt['lines'][number], price: string): PricedQuantity {
  return { stockItemId, quantity: decimal(quantity), price: decimal(price) };
}

function showPrice({ price, quantity }: Pick<PricedQuantity, 'price' | 'quantity'>): PaidPrice {
  return { price: price.toString(), quantity: quantity.toString() };
}

export function describeOrder({ lines, receipts, ...facts }: StoredOrder): ShownOrder {
  const inOrder = receipts.toSorted((one, other) => one.happenedAt.getTime() - other.happenedAt.getTime() || one.recordingOrder - other.recordingOrder);
  const receivedLines = inOrder.flatMap((receipt) => receipt.lines);
  const isWaiting = receipts.length === 0;
  const comparison = compareWithOrder(
    lines.map((line) => toPricedQuantity(line, line.agreedPrice)),
    receivedLines.map((line) => toPricedQuantity(line, line.price)),
  );
  const names = new Map(receivedLines.map(({ stockItemId, name, unit }) => [stockItemId, { stockItemId, name, unit }]));

  return {
    ...facts,
    state: isWaiting ? 'waiting' : 'received',
    lines: lines.map(({ stockItemId, name, unit, quantity, agreedPrice }) => {
      const compared = comparison.items.get(stockItemId);
      if (!compared) throw new Error(`The item ${stockItemId} of the order ${facts.id} is not compared`);
      return {
        stockItemId,
        name,
        unit,
        quantity: decimal(quantity).toString(),
        agreedPrice: decimal(agreedPrice).toString(),
        received: compared.received.toString(),
        quantityDifference: isWaiting ? null : compared.quantityDifference.toString(),
        prices: compared.prices.map((price) => ({ ...showPrice(price), priceDifference: price.priceDifference.toString() })),
        overpaid: isWaiting ? null : compared.overpaid.toString(),
      };
    }),
    notOrdered: [...comparison.notOrdered].flatMap(([stockItemId, { received, prices }]) => {
      const named = names.get(stockItemId);
      return named ? [{ ...named, received: received.toString(), prices: prices.map(showPrice) }] : [];
    }),
    overpaid: isWaiting ? null : comparison.overpaid.toString(),
    receipts: inOrder.map(({ documentId, happenedAt, userName }) => ({ documentId, happenedAt: happenedAt.toISOString(), userName })),
  };
}
