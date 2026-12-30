import { type Decimal, decimal, findPriceRise, receiptPriceOf } from '@rms/domain';
import { and, eq, gte, inArray, type SQL, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';

import type { DayStart, VenueDay } from '../calendar-day.ts';
import { documentLines, documents, documentVersions, priceRiseReviewLines } from '../database/schema.ts';
import { FIRST_VERSION } from '../stock/document-versions.ts';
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
}

/** At which prices somebody has reviewed a rise that ended with this receipt of this item. */
export type ReviewedPrices = ReadonlyMap<string, readonly string[]>;

export function reviewedKeyOf({ receiptId, stockItemId }: Pick<ReceiptRow, 'receiptId' | 'stockItemId'>): string {
  return `${receiptId}/${stockItemId}`;
}

function onlyWanted(wanted: Wanted | undefined): SQL {
  return (wanted && and(inArray(documentVersions.warehouseId, [...wanted.warehouseIds]), inArray(documentLines.stockItemId, [...wanted.stockItemIds]))) ?? sql`true`;
}

/**
 * All receipts since that moment, and of each of their items the last one before it: with that the comparison begins. What
 * nobody has brought since then cannot have become dearer, so nothing is told of it.
 */
async function readReceipts(transaction: NodePgDatabase, since: Date, wanted: Wanted | undefined): Promise<ReceiptRow[]> {
  const { rows } = await transaction.execute<ReceiptRow & Record<string, unknown>>(sql`
    with brought as not materialized (
      select ${documentVersions.warehouseId} as warehouse_id, ${documentLines.stockItemId} as stock_item_id, ${documentVersions.happenedAt} as happened_at, ${documents.recordingOrder} as recording_order,
        ${documents.id} as receipt_id, ${documentVersions.purchaseOrderId} as order_id, ${documentLines.quantity} as quantity, ${documentLines.quantity} * ${documentLines.price} as cost
      from ${documents}
        join ${documentVersions} on ${documentVersions.documentId} = ${documents.id}
          and not exists (select from ${documentVersions} as newer where newer.document_id = ${documents.id} and newer.version > ${documentVersions.version})
        join ${documentLines} on ${documentLines.documentVersionId} = ${documentVersions.id}
      where ${documents.kind} = 'goods_receipt' and ${documentLines.quantity} > 0 and ${onlyWanted(wanted)}
    ),
    recent as (
      select warehouse_id, stock_item_id, happened_at, recording_order, receipt_id, order_id, sum(cost) as cost, sum(quantity) as quantity
      from brought where happened_at >= ${since} group by 1, 2, 3, 4, 5, 6
    ),
    -- All lines of one receipt have the same place.
    ranked as (
      select brought.*, rank() over (partition by warehouse_id, stock_item_id order by happened_at desc, recording_order desc) as place from brought where happened_at < ${since}
    ),
    receipts as (
      select recent.*, false as is_earlier from recent
      union all
      select warehouse_id, stock_item_id, happened_at, recording_order, receipt_id, order_id, sum(cost), sum(quantity), true
      from ranked where place = 1 and (warehouse_id, stock_item_id) in (select warehouse_id, stock_item_id from recent) group by 1, 2, 3, 4, 5, 6
    )
    select warehouse_id as "warehouseId", stock_item_id as "stockItemId", receipt_id as "receiptId", order_id as "orderId",
      to_char(happened_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as "happenedAt", cost::text as cost, quantity::text as quantity, is_earlier as "isEarlier"
    from receipts
    order by warehouse_id, stock_item_id, happened_at, recording_order`);
  return rows;
}

/** Only of receipts since that moment: before it nobody has to know. */
async function readReviewedPrices(transaction: NodePgDatabase, since: Date): Promise<ReviewedPrices> {
  const rows = await transaction
    .select({ receiptId: priceRiseReviewLines.receiptId, stockItemId: priceRiseReviewLines.stockItemId, price: priceRiseReviewLines.price })
    .from(priceRiseReviewLines)
    .innerJoin(documentVersions, and(eq(documentVersions.documentId, priceRiseReviewLines.receiptId), eq(documentVersions.version, FIRST_VERSION)))
    .where(gte(documentVersions.happenedAt, since));
  return new Map([...Map.groupBy(rows, reviewedKeyOf)].map(([key, own]) => [key, own.map(({ price }) => price)]));
}

/** The open rise of one item in one warehouse. The receipts are in the order of happening. */
export function toOpenRise(receipts: readonly ReceiptRow[], reviewed: ReviewedPrices): OpenRise | undefined {
  const priced = receipts.map((receipt) => {
    const { cost, quantity, isEarlier } = receipt;
    const ofReceipt = { cost: decimal(cost), quantity: decimal(quantity) };
    // A corrected price has not been reviewed by anybody. Corrected back, it has.
    const isReviewed = reviewed.get(reviewedKeyOf(receipt))?.some((price) => decimal(price).toString() === receiptPriceOf(ofReceipt).toString()) ?? false;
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
  const since = startOf(await readFirstShownDay(transaction, dayOf));
  const receipts = await readReceipts(transaction, since, wanted);
  const reviewed = await readReviewedPrices(transaction, since);
  return [...Map.groupBy(receipts, ({ warehouseId, stockItemId }) => `${warehouseId}/${stockItemId}`).values()].flatMap((own) => toOpenRise(own, reviewed) ?? []);
}
