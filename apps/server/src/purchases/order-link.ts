import { eq } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';

import { purchaseOrders, suppliers } from '../database/schema.ts';

export interface OrderedFrom {
  readonly warehouseId: string;
  readonly supplierName: string;
}

/** What a receipt has to know of the order that it names. Undefined if there is no such order. An order never changes. */
export async function findOrderedFrom(database: NodePgDatabase, orderId: string): Promise<OrderedFrom | undefined> {
  const [order] = await database
    .select({ warehouseId: purchaseOrders.warehouseId, supplierName: suppliers.name })
    .from(purchaseOrders)
    .innerJoin(suppliers, eq(suppliers.id, purchaseOrders.supplierId))
    .where(eq(purchaseOrders.id, orderId));
  return order;
}
