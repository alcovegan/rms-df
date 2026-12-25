import { agreedPriceInForce, decimal } from '@rms/domain';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';

import type { VenueDay } from '../calendar-day.ts';
import type { Database } from '../database/database.ts';
import { agreedPrices, auditLog, purchaseOrderLines, purchaseOrders, warehouses } from '../database/schema.ts';
import { holdPricesOf, waitForDocument } from '../database/turns.ts';
import { refuse, type Refused } from '../stock/document-store.ts';
import { nameItems, readItems } from '../stock/document-versions.ts';
import { isSameOrder, type OrderContent, type OrderToRecord } from './order-body.ts';
import { findSupplier, type PriceRefusal } from './price-store.ts';

export type OrderRefusal =
  | PriceRefusal
  /** Today another price is in force than the one that the author has seen, or none. */
  | 'agreed_price_changed';

export type OrderOutcome = { readonly state: 'recorded' | 'repeated' } | Refused<OrderRefusal>;

/** Records an order together with its entry of the audit log or nothing at all. The same one may be sent again. */
export type RecordOrder = (order: OrderToRecord) => Promise<OrderOutcome>;

export interface OrderRecorderOptions extends Pick<Database, 'inShortTransaction'> {
  readonly dayOf: VenueDay;
}

async function findOrder(database: NodePgDatabase, id: string): Promise<OrderContent | undefined> {
  const [order] = await database.select().from(purchaseOrders).where(eq(purchaseOrders.id, id));
  if (!order) return undefined;
  const lines = await database.select().from(purchaseOrderLines).where(eq(purchaseOrderLines.purchaseOrderId, id)).orderBy(asc(purchaseOrderLines.lineNumber));
  return { ...order, lines: lines.map((line) => ({ ...line, quantity: decimal(line.quantity) })) };
}

/** By the clock of the database, at this very moment of the transaction. */
async function readToday(transaction: NodePgDatabase, dayOf: VenueDay): Promise<string> {
  const { rows } = await transaction.execute<{ now: string }>(
    sql`select to_char(clock_timestamp() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as "now"`,
  );
  const [row] = rows;
  if (!row) throw new Error('The database has not told its time');
  return dayOf(new Date(row.now));
}

/** The prices in force by the item. */
async function readPricesInForce(database: NodePgDatabase, supplierId: string, itemIds: readonly string[], day: string) {
  const rows = await database
    .select()
    .from(agreedPrices)
    .where(and(eq(agreedPrices.supplierId, supplierId), inArray(agreedPrices.stockItemId, [...itemIds])));
  return new Map([...Map.groupBy(rows, ({ stockItemId }) => stockItemId)].map(([item, prices]) => [item, agreedPriceInForce(prices, day)]));
}

export function createOrderRecorder({ inShortTransaction, dayOf }: OrderRecorderOptions): RecordOrder {
  return (order) =>
    inShortTransaction(async (transaction): Promise<OrderOutcome> => {
      const { id, supplierId, warehouseId, authorId, lines } = order;
      const itemIds = lines.map(({ stockItemId }) => stockItemId);

      await waitForDocument(transaction, id);
      const earlier = await findOrder(transaction, id);
      if (earlier) return isSameOrder(earlier, order) ? { state: 'repeated' } : refuse('recorded_differently');

      // Until the order is there, nobody agrees another price with this supplier.
      await holdPricesOf(transaction, supplierId);
      const supplier = await findSupplier(transaction, supplierId);
      const [warehouse] = await transaction.select({ name: warehouses.name }).from(warehouses).where(eq(warehouses.id, warehouseId));
      const items = await readItems(transaction, itemIds);
      if (!supplier || !warehouse || items.length < itemIds.length) return refuse('not_found');
      if (items.some(({ kind }) => kind === 'preparation')) return refuse('not_goods');

      const inForce = await readPricesInForce(transaction, supplierId, itemIds, await readToday(transaction, dayOf));
      const itemOf = nameItems(items);
      const ordered = lines.flatMap(({ stockItemId, quantity, agreedPriceId }) => {
        const agreed = inForce.get(stockItemId);
        if (agreed?.id !== agreedPriceId) return [];
        const { name, unit } = itemOf(stockItemId);
        return [{ stockItemId, name, unit, quantity: quantity.toString(), agreedPriceId, agreedPrice: decimal(agreed.price).toString() }];
      });
      if (ordered.length < lines.length) return refuse('agreed_price_changed');

      await transaction.insert(purchaseOrders).values({ id, supplierId, warehouseId, authorId });
      await transaction.insert(purchaseOrderLines).values(
        ordered.map(({ stockItemId, quantity, agreedPriceId, agreedPrice }, index) => ({
          purchaseOrderId: id,
          lineNumber: index + 1,
          stockItemId,
          quantity,
          agreedPriceId,
          agreedPrice,
        })),
      );
      await transaction.insert(auditLog).values({
        userId: authorId,
        action: 'purchase_order_recorded',
        content: {
          purchaseOrderId: id,
          supplier: { id: supplierId, name: supplier.name },
          warehouseName: warehouse.name,
          lines: ordered.map(({ stockItemId, name, unit, quantity, agreedPrice }) => ({ stockItemId, name, unit, quantity, price: agreedPrice })),
        },
      });
      return { state: 'recorded' };
    });
}
