import { type Decimal, decimal, RECEIVED_QUANTITY } from '@rms/domain';
import { z } from 'zod';

import { idSchema, MOST_LINES, numberSchema } from '../stock/document-body.ts';

export const purchaseOrderSchema = z
  .object({
    id: idSchema.describe('Made by the phone. The same order sent again has the same id'),
    supplierId: idSchema,
    warehouseId: idSchema.describe('Where the goods are to come'),
    lines: z
      .array(
        z.object({
          stockItemId: idSchema,
          quantity: numberSchema(RECEIVED_QUANTITY),
          agreedPriceId: idSchema.describe('The agreed price that the person has seen'),
        }),
      )
      .min(1)
      .max(MOST_LINES)
      .refine((lines) => new Set(lines.map(({ stockItemId }) => stockItemId)).size === lines.length, {
        error: 'An item can be ordered only once',
      }),
  })
  .meta({ id: 'NewPurchaseOrder' });

export interface OrderLine {
  readonly stockItemId: string;
  readonly quantity: Decimal;
  readonly agreedPriceId: string;
}

/** What an order says, whoever keeps it. */
export interface OrderContent {
  readonly supplierId: string;
  readonly warehouseId: string;
  readonly authorId: string;
  /** In the order in which the author has written them. */
  readonly lines: readonly OrderLine[];
}

export interface OrderToRecord extends OrderContent {
  readonly id: string;
}

export function toOrder({ lines, ...body }: z.output<typeof purchaseOrderSchema>, authorId: string): OrderToRecord {
  return { ...body, authorId, lines: lines.map(({ quantity, ...line }) => ({ ...line, quantity: decimal(quantity) })) };
}

function isSameLine(one: OrderLine, other: OrderLine | undefined): boolean {
  return (
    one.stockItemId === other?.stockItemId && one.agreedPriceId === other.agreedPriceId && one.quantity.toString() === other.quantity.toString()
  );
}

/** Whether an order is the same one sent again. Values count, not how they are written. */
export function isSameOrder(one: OrderContent, other: OrderContent): boolean {
  return (
    one.supplierId === other.supplierId &&
    one.warehouseId === other.warehouseId &&
    one.authorId === other.authorId &&
    one.lines.length === other.lines.length &&
    one.lines.every((line, index) => isSameLine(line, other.lines[index]))
  );
}
