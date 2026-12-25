import { type Decimal, decimal, findNumberProblem, type NumberProblem, RECEIVED_QUANTITY, sumOf } from '@rms/domain';
import { z } from 'zod';

import { readEntered, toNumberText } from '../forms/entered-number.ts';
import type { Choices } from '../stock/ask-stock.ts';
import type { AgreedPrice, Supplier } from './ask-suppliers.ts';

const enteredOrderLineSchema = z.object({
  /** Only for this page: tells the lines apart while some of them are added and removed. */
  key: z.string(),
  stockItemId: z.string(),
  quantity: z.string(),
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
  readonly stockItemId?: 'missing' | 'repeated';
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
  const lineMistakes = lines.map(({ stockItemId, quantity }, index): OrderLineMistakes => {
    const isRepeated = lines.slice(0, index).some((line) => line.stockItemId === stockItemId);
    const quantityMistake = findNumberProblem(toNumberText(quantity), RECEIVED_QUANTITY);
    return {
      ...(!findPriceOf(prices, stockItemId) ? { stockItemId: 'missing' as const } : isRepeated && { stockItemId: 'repeated' as const }),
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
    lines: lines.map(({ stockItemId, quantity }) => ({
      stockItemId,
      quantity: toNumberText(quantity),
      agreedPriceId: findPriceOf(prices, stockItemId)?.id ?? '',
    })),
  };
}
