import { type Decimal, decimal, findNumberProblem, type NumberProblem, RECEIVED_QUANTITY, sumOf } from '@rms/domain';
import { z } from 'zod';

import { exactNumberSchema } from '../lib/exact-number.ts';
import { readEntered, toNumberText } from '../forms/entered-number.ts';
import type { Choices } from '../stock/ask-stock.ts';
import type { AgreedPrice, Supplier } from './ask-suppliers.ts';

const enteredOrderLineSchema = z.object({
  /** Only for this page: tells the lines apart while some of them are added and removed. */
  key: z.string(),
  stockItemId: z.string(),
  quantity: z.string(),
  /** The agreed price that the person has seen when they chose the item. A newer one on the page does not replace it by itself. */
  seenPrice: z.object({ id: z.string(), price: exactNumberSchema }).optional(),
  /** What it was before the server has refused it. */
  earlierPrice: exactNumberSchema.optional(),
});

/** What a person has chosen and typed, right or wrong. Nothing chosen is an empty text. */
export const enteredOrderSchema = z.object({
  userId: z.string(),
  warehouseId: z.string(),
  supplierId: z.string(),
  lines: z.array(enteredOrderLineSchema).min(1),
});
export type EnteredOrderLine = z.infer<typeof enteredOrderLineSchema>;
export type EnteredOrder = z.infer<typeof enteredOrderSchema>;

export const orderBodySchema = z.object({
  id: z.string(),
  supplierId: z.string(),
  warehouseId: z.string(),
  lines: z.array(z.object({ stockItemId: z.string(), quantity: z.string(), agreedPriceId: z.string() })),
});
export type OrderBody = z.infer<typeof orderBodySchema>;

export interface OrderLineMistakes {
  /** `noPrice`: an item is chosen, but today nothing is agreed about it with this supplier. */
  readonly stockItemId?: 'missing' | 'noPrice' | 'repeated';
  readonly quantity?: NumberProblem;
}

export interface OrderMistakes {
  readonly isUserMissing: boolean;
  readonly isWarehouseMissing: boolean;
  readonly isSupplierMissing: boolean;
  /** In the order of the lines. */
  readonly lines: readonly OrderLineMistakes[];
  readonly count: number;
}

export function findPriceOf(prices: readonly AgreedPrice[], stockItemId: string): AgreedPrice | undefined {
  return prices.find((price) => price.stockItemId === stockItemId);
}

function findItemMistake(lines: readonly EnteredOrderLine[], index: number, prices: readonly AgreedPrice[]): OrderLineMistakes['stockItemId'] {
  const chosen = lines[index]?.stockItemId;
  if (!chosen) return 'missing';
  if (!findPriceOf(prices, chosen)) return 'noPrice';
  return lines.slice(0, index).some(({ stockItemId }) => stockItemId === chosen) ? 'repeated' : undefined;
}

/** Everything that keeps the order from being sent. `prices`: those in force today with the chosen supplier. */
export function findOrderMistakes(
  { userId, warehouseId, supplierId, lines }: EnteredOrder,
  { users, warehouses }: Pick<Choices, 'users' | 'warehouses'>,
  suppliers: readonly Pick<Supplier, 'id'>[],
  prices: readonly AgreedPrice[],
): OrderMistakes {
  const isUserMissing = !users.some(({ id }) => id === userId);
  const isWarehouseMissing = !warehouses.some(({ id }) => id === warehouseId);
  const isSupplierMissing = !suppliers.some(({ id }) => id === supplierId);
  const lineMistakes = lines.map(({ quantity }, index): OrderLineMistakes => {
    const itemMistake = findItemMistake(lines, index, prices);
    const quantityMistake = findNumberProblem(toNumberText(quantity), RECEIVED_QUANTITY);
    return {
      ...(itemMistake && { stockItemId: itemMistake }),
      ...(quantityMistake && { quantity: quantityMistake }),
    };
  });
  const count = [isUserMissing, isWarehouseMissing, isSupplierMissing].filter(Boolean).length + lineMistakes.flatMap((mistakes) => Object.keys(mistakes)).length;
  return { isUserMissing, isWarehouseMissing, isSupplierMissing, lines: lineMistakes, count };
}

export function hasOrderContent({ supplierId, lines }: EnteredOrder): boolean {
  return supplierId !== '' || lines.some(({ stockItemId, quantity }) => stockItemId !== '' || quantity.trim() !== '');
}

/** What a line costs at the agreed price. Undefined while its item or its quantity is missing or wrong. */
export function costOfOrderLine({ stockItemId, quantity }: EnteredOrderLine, prices: readonly AgreedPrice[]): Decimal | undefined {
  const [amount, agreed] = [readEntered(quantity, RECEIVED_QUANTITY), findPriceOf(prices, stockItemId)];
  return amount && agreed && amount.times(decimal(agreed.price));
}

/** Of the lines that can be counted already. */
export function sumOfOrder(lines: readonly EnteredOrderLine[], prices: readonly AgreedPrice[]): Decimal {
  return sumOf(lines.map((line) => costOfOrderLine(line, prices)).filter((cost) => cost !== undefined));
}

/** Only for an order without mistakes. The ids tell the server which prices the person has seen. */
export function toOrderBody(id: string, { supplierId, warehouseId, lines }: EnteredOrder, prices: readonly AgreedPrice[]): OrderBody {
  return {
    id,
    supplierId,
    warehouseId,
    lines: lines.map(({ stockItemId, quantity, seenPrice }) => ({
      stockItemId,
      quantity: toNumberText(quantity),
      agreedPriceId: (seenPrice ?? findPriceOf(prices, stockItemId))?.id ?? '',
    })),
  };
}
