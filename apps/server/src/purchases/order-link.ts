import type { Scope } from '@rms/domain';
import { and, eq } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';

import { warehouseInScope } from '../access/scope.ts';
import { purchaseOrders, suppliers } from '../database/schema.ts';

export interface OrderedFrom {
  readonly warehouseId: string;
  readonly supplierName: string;
}

/** What a receipt has to know of the order that it names. Undefined if there is no such order in the scope. An order never changes. */
export async function findOrderedFrom(database: NodePgDatabase, orderId: string, scope: Scope): Promise<OrderedFrom | undefined> {
  const [order] = await database
    .select({ warehouseId: purchaseOrders.warehouseId, supplierName: suppliers.name })
    .from(purchaseOrders)
    .innerJoin(suppliers, eq(suppliers.id, purchaseOrders.supplierId))
    .where(and(eq(purchaseOrders.id, orderId), warehouseInScope(purchaseOrders.warehouseId, scope)));
  return order;
}
