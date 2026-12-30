import { type Decimal, decimal, findPriceRise, receiptPriceOf } from '@rms/domain';
import { and, inArray, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';

import type { DayStart, VenueDay } from '../calendar-day.ts';
import { documentLines, documents, documentVersions, priceRiseReviewLines } from '../database/schema.ts';
import { readFirstShownDay } from './shown-days.ts';

/** An item has become dearer in a warehouse, and nobody has reviewed it. */
export interface OpenRise {
  readonly warehouseId: string;
  readonly stockItemId: string;
  readonly earlierPrice: Decimal;
  readonly price: Decimal;
  readonly percent: Decimal;
  readonly extraCost: Decimal;
  /** The moment of the receipt that it began with, ISO 8601 in UTC. */
  readonly since: string;
  /** How many belong to it. */
  readonly receipts: number;
  readonly lastReceiptId: string;
  /** Null if the last receipt came for no order. */
  readonly lastOrderId: string | null;
}

/** Only these warehouses and these items. */
export interface Wanted {
  readonly warehouseIds: readonly string[];
  readonly stockItemIds: readonly string[];
}

export interface ReceiptRow {
  readonly warehouseId: string;
  readonly stockItemId: string;
  readonly receiptId: string;
  readonly orderId: string | null;
  readonly happenedAt: string;
  readonly cost: string;
  readonly quantity: string;
  /** Before the days that count. Of every item there is one at most, the last one. */
  readonly isEarlier: boolean;
  /** At which prices somebody has reviewed a rise that ended with it. Null if nobody has. */
  readonly reviewedPrices: readonly string[] | null;
}

/** All receipts since that moment, and of each of their items the last one before it: with that the comparison begins. */
async function readReceipts(transaction: NodePgDatabase, since: Date, wanted: Wanted | undefined): Promise<ReceiptRow[]> {
  const isWanted = wanted ? and(inArray(documentVersions.warehouseId, [...wanted.warehouseIds]), inArray(documentLines.stockItemId, [...wanted.stockItemIds])) : sql`true`;
  const { rows } = await transaction.execute<ReceiptRow & Record<string, unknown>>(sql`
    with came as (
      select ${documentVersions.warehouseId} as warehouse_id, ${documentLines.stockItemId} as stock_item_id, ${documents.id} as receipt_id, ${documents.recordingOrder} as recording_order,
        ${documentVersions.happenedAt} as happened_at, ${documentVersions.purchaseOrderId} as order_id,
        sum(${documentLines.quantity} * ${documentLines.price}) as cost, sum(${documentLines.quantity}) as quantity
      from ${documents}
        join ${documentVersions} on ${documentVersions.documentId} = ${documents.id}
          and not exists (select from ${documentVersions} as newer where newer.document_id = ${documents.id} and newer.version > ${documentVersions.version})
        join ${documentLines} on ${documentLines.documentVersionId} = ${documentVersions.id}
      where ${documents.kind} = 'goods_receipt' and ${documentLines.quantity} > 0 and ${isWanted}
      group by ${documents.id}, ${documentVersions.id}, ${documentLines.stockItemId}
    ),
    followed as (
      select came.*, lead(happened_at) over (partition by warehouse_id, stock_item_id order by happened_at, recording_order) as next_at from came
    )
    select warehouse_id as "warehouseId", stock_item_id as "stockItemId", receipt_id as "receiptId", order_id as "orderId",
      to_char(happened_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as "happenedAt", cost::text as cost, quantity::text as quantity, happened_at < ${since} as "isEarlier",
      (select array_agg(${priceRiseReviewLines.price}::text) from ${priceRiseReviewLines}
        where ${priceRiseReviewLines.receiptId} = receipt_id and ${priceRiseReviewLines.stockItemId} = followed.stock_item_id and ${priceRiseReviewLines.warehouseId} = followed.warehouse_id) as "reviewedPrices"
    from followed
    where happened_at >= ${since} or next_at >= ${since}
    order by warehouse_id, stock_item_id, happened_at, recording_order`);
  return rows;
}

/** The open rise of one item in one warehouse. The receipts are in the order of happening. */
export function toOpenRise(receipts: readonly ReceiptRow[]): OpenRise | undefined {
  const priced = receipts.map(({ cost, quantity, isEarlier, reviewedPrices }) => {
    const ofReceipt = { cost: decimal(cost), quantity: decimal(quantity) };
    // A corrected price has not been reviewed by anybody. Corrected back, it has.
    const isReviewed = reviewedPrices?.some((price) => decimal(price).toString() === receiptPriceOf(ofReceipt).toString()) ?? false;
    return { ...ofReceipt, isReviewed: isReviewed || isEarlier };
  });
  const rise = findPriceRise(priced);
  const [first, last] = [rise && receipts[rise.first], receipts.at(-1)];
  if (!rise || !first || !last) return undefined;
  const { warehouseId, stockItemId, receiptId, orderId } = last;
  const { earlierPrice, price, percent, extraCost } = rise;
  return { warehouseId, stockItemId, earlierPrice, price, percent, extraCost, since: first.happenedAt, receipts: receipts.length - rise.first, lastReceiptId: receiptId, lastOrderId: orderId };
}

export interface VenueClock {
  readonly dayOf: VenueDay;
  readonly startOf: DayStart;
}

/** Everything that has become dearer within the last days and that nobody has reviewed. The caller sees to it that all of it is of one moment. */
export async function readOpenRises(transaction: NodePgDatabase, { dayOf, startOf }: VenueClock, wanted?: Wanted): Promise<OpenRise[]> {
  const receipts = await readReceipts(transaction, startOf(await readFirstShownDay(transaction, dayOf)), wanted);
  return [...Map.groupBy(receipts, ({ warehouseId, stockItemId }) => `${warehouseId}/${stockItemId}`).values()].flatMap((own) => toOpenRise(own) ?? []);
}
