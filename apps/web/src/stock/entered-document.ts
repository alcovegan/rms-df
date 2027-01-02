import { COUNTED_QUANTITY, type Decimal, decimal, findNumberProblem, type NumberProblem, PRICE, RECEIVED_QUANTITY, sumOf } from '@rms/domain';
import { z } from 'zod';

import { readEntered, toNumberText } from '../forms/entered-number.ts';
import type { ExactNumber } from '../lib/exact-number.ts';
import type { Choices, StockItem, StockRow, Warehouse } from './ask-stock.ts';

export type DocumentKind = 'goods_receipt' | 'stocktake';

/** As the server takes it. */
export const MOST_LINES = 200;

const enteredLineSchema = z.object({
  /** Only for this page: tells the lines apart while some of them are added and removed. */
  key: z.string(),
  stockItemId: z.string(),
  quantity: z.string(),
  price: z.string(),
  /** Brought by the chosen order: then the item is no question any more. */
  isOrdered: z.boolean().optional(),
});

/** What a person has chosen and typed, right or wrong. Nothing chosen is an empty text. */
export const enteredDocumentSchema = z.object({
  userId: z.string(),
  warehouseId: z.string(),
  /** Only of a receipt. Left out or empty if there is no order, as in every draft from before the orders. */
  purchaseOrderId: z.string().optional(),
  /** The receipts of the order that were there when it was chosen. Only for this page. */
  knownReceiptIds: z.array(z.string()).optional(),
  /** Only of a receipt: the goods came before now. Left out in a draft from before this question. */
  isEarlier: z.boolean().optional(),
  /** `2026-12-27T08:30` by the clock of the reader, empty while it is not complete. Stays when `isEarlier` is taken back. */
  cameAt: z.string().optional(),
  lines: z.array(enteredLineSchema).min(1),
});

export type EnteredLine = z.infer<typeof enteredLineSchema>;
export type EnteredDocument = z.infer<typeof enteredDocumentSchema>;

export const documentBodySchema = z.object({
  id: z.string(),
  warehouseId: z.string(),
  happenedAt: z.string(),
  purchaseOrderId: z.string().optional(),
  lines: z.array(z.object({ stockItemId: z.string(), quantity: z.string(), price: z.string() })),
});
export type DocumentBody = z.infer<typeof documentBodySchema>;

export interface LineMistakes {
  readonly stockItemId?: 'missing' | 'repeated';
  readonly quantity?: NumberProblem;
  readonly price?: NumberProblem;
}

export interface Mistakes {
  readonly isWarehouseMissing: boolean;
  /** In the order of the lines. */
  readonly lines: readonly LineMistakes[];
  readonly count: number;
}

function quantityRule(kind: DocumentKind) {
  return kind === 'stocktake' ? COUNTED_QUANTITY : RECEIVED_QUANTITY;
}

/** A preparation is made and not bought. It can be there from the beginning. */
export function findOfferedItems(kind: DocumentKind, stockItems: readonly StockItem[]): StockItem[] {
  return stockItems.filter((item) => kind === 'stocktake' || item.kind !== 'preparation');
}

function findItemMistake(kind: DocumentKind, lines: readonly EnteredLine[], index: number, { stockItems }: Choices) {
  const chosen = lines[index]?.stockItemId;
  if (!findOfferedItems(kind, stockItems).some(({ id }) => id === chosen)) return 'missing';
  // An item may arrive at two prices, but it is counted once.
  const isRepeated = kind === 'stocktake' && lines.slice(0, index).some(({ stockItemId }) => stockItemId === chosen);
  return isRepeated ? 'repeated' : undefined;
}

/** Everything that keeps the document from being sent. */
export function findMistakes(kind: DocumentKind, { warehouseId, lines }: EnteredDocument, choices: Choices): Mistakes {
  const isWarehouseMissing = !choices.warehouses.some(({ id }) => id === warehouseId);
  const lineMistakes = lines.map(({ quantity, price }, index): LineMistakes => {
    const itemMistake = findItemMistake(kind, lines, index, choices);
    const quantityMistake = findNumberProblem(toNumberText(quantity), quantityRule(kind));
    const priceMistake = findNumberProblem(toNumberText(price), PRICE);
    return {
      ...(itemMistake && { stockItemId: itemMistake }),
      ...(quantityMistake && { quantity: quantityMistake }),
      ...(priceMistake && { price: priceMistake }),
    };
  });
  const count = Number(isWarehouseMissing) + lineMistakes.flatMap((mistakes) => Object.keys(mistakes)).length;
  return { isWarehouseMissing, lines: lineMistakes, count };
}

/** Whether something has been typed: a chosen item alone is quickly chosen again. */
export function hasNumbers({ quantity, price }: EnteredLine): boolean {
  return [quantity, price].some((text) => text.trim() !== '');
}

export function hasContent({ stockItemId, quantity, price }: EnteredLine): boolean {
  return [stockItemId, quantity, price].some((text) => text.trim() !== '');
}

/** Whether a form is about a warehouse that the person may not see any more, or never did. */
export function isWarehouseGone(warehouseId: string, warehouses: readonly Warehouse[]): boolean {
  return warehouseId !== '' && !warehouses.some(({ id }) => id === warehouseId);
}

/** The one of a form, if it is another one than the person has chosen since. */
export function findOtherWarehouse(warehouseId: string, warehouses: readonly Warehouse[], chosenId: string | undefined): Warehouse | undefined {
  if (warehouseId === chosenId || !warehouses.some(({ id }) => id === chosenId)) return undefined;
  return warehouses.find(({ id }) => id === warehouseId);
}

/** The warehouse of a draft that was begun before a person has chosen another one. */
export function findForeignWarehouse(
  { warehouseId, lines }: EnteredDocument,
  warehouses: readonly Warehouse[],
  chosenId: string | undefined,
): Warehouse | undefined {
  return lines.some(hasContent) ? findOtherWarehouse(warehouseId, warehouses, chosenId) : undefined;
}

/** Exact cost of a line. Undefined while one of its numbers is missing or wrong. */
export function costOfLine(kind: DocumentKind, { quantity, price }: EnteredLine): Decimal | undefined {
  const [exactQuantity, exactPrice] = [readEntered(quantity, quantityRule(kind)), readEntered(price, PRICE)];
  return exactQuantity && exactPrice && exactQuantity.times(exactPrice);
}

/** Sum of the lines that can be counted already. */
export function sumOfDocument(kind: DocumentKind, lines: readonly EnteredLine[]): Decimal {
  return sumOf(lines.map((line) => costOfLine(kind, line)).filter((cost) => cost !== undefined));
}

/** For Intl, which reads all digits of a text. */
export function toExactNumber(number: Decimal): ExactNumber {
  return number.toString() as ExactNumber;
}

/**
 * How much of the item there was right before a receipt. Counted back from the answer: the stock that the page has seen
 * earlier may have changed since.
 */
export function quantityBefore({ lines }: DocumentBody, { stockItemId, quantity }: Pick<StockRow, 'stockItemId' | 'quantity'>): Decimal {
  const received = lines.filter((line) => line.stockItemId === stockItemId).map((line) => decimal(line.quantity));
  return decimal(quantity).minus(sumOf(received));
}

/** Only for a document without mistakes. */
export function toDocumentBody(id: string, happenedAt: string, { warehouseId, purchaseOrderId, lines }: EnteredDocument): DocumentBody {
  return {
    id,
    warehouseId,
    happenedAt,
    ...(purchaseOrderId && { purchaseOrderId }),
    lines: lines.map(({ stockItemId, quantity, price }) => ({
      stockItemId,
      quantity: toNumberText(quantity),
      price: toNumberText(price),
    })),
  };
}
