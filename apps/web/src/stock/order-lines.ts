import type { Order, OrderLine } from '../purchases/ask-orders.ts';
import { findLacking } from '../purchases/differences.ts';
import { type EnteredDocument, type EnteredLine, hasNumbers } from './entered-document.ts';

/**
 * The lines of a receipt after an order was chosen: one for every ordered item that has not come completely, and everything
 * that has been typed already. Nothing but the item is filled in: what has come has to be counted.
 */
export function linesOfOrder(lines: readonly EnteredLine[], order: Order, createLine: (stockItemId: string) => EnteredLine): EnteredLine[] {
  const typed = lines.filter(hasNumbers);
  const ofOrder = findLacking(order.lines).flatMap(({ stockItemId }) => {
    const own = typed.filter((line) => line.stockItemId === stockItemId);
    return (own.length > 0 ? own : [createLine(stockItemId)]).map((line) => ({ ...line, isOrdered: true }));
  });
  const keys = new Set(ofOrder.map(({ key }) => key));
  return [...ofOrder, ...withoutOrder(typed).filter(({ key }) => !keys.has(key))];
}

/** Only what has been typed. A line belongs to no order any more. */
export function withoutOrder(lines: readonly EnteredLine[]): EnteredLine[] {
  return lines.filter(hasNumbers).map(({ isOrdered: _isOrdered, ...line }) => line);
}

export function findOrderLine(order: Order | undefined, stockItemId: string): OrderLine | undefined {
  return order?.lines.find((line) => line.stockItemId === stockItemId);
}

/** What has been recorded for the chosen order since it was chosen: maybe the same goods. */
export function findNewReceipts({ receipts }: Order, { knownReceiptIds = [] }: Pick<EnteredDocument, 'knownReceiptIds'>): Order['receipts'] {
  return receipts.filter(({ documentId }) => !knownReceiptIds.includes(documentId));
}

/** What is still lacking and has no line in the receipt: it has not come this time either. */
export function findNotCome(order: Order, lines: readonly EnteredLine[]): OrderLine[] {
  return findLacking(order.lines).filter(({ stockItemId }) => !lines.some((line) => line.stockItemId === stockItemId));
}
