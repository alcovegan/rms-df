import { decimal, type Scope } from '@rms/domain';
import { and, eq, inArray } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';

import { warehouseInScope } from '../access/scope.ts';
import type { Database } from '../database/database.ts';
import { auditLog, documentLines, documents, documentVersions, priceRiseReviewLines, priceRiseReviews, warehouses } from '../database/schema.ts';
import { waitForDocument, waitForWarehouses } from '../database/turns.ts';
import type { ReviewOutcome, ReviewRefusal } from '../shortages/review-store.ts';
import { refuse } from '../stock/document-store.ts';
import { FIRST_VERSION, nameItems, readItems } from '../stock/document-versions.ts';
import { type OpenRise, readOpenRises } from './open-rises.ts';
import { isAsSeen, isSameRiseReview, keyOf, type RiseReviewContent, type RiseReviewToRecord, type SeenRise } from './rise-review-body.ts';
import { readFirstShown, type VenueClock } from './shown-days.ts';

/**
 * Records a review of all these rises together with its entry of the audit log or nothing at all. The same one may be sent
 * again. `changed_meanwhile`: one of them is not open with this receipt, this price and, if it is sent, this sum. A warehouse that
 * is not in the scope is not found, and then nothing is recorded, also if all the others are.
 */
export type RecordRiseReview = (review: RiseReviewToRecord, scope: Scope) => Promise<ReviewOutcome>;

/** What was reviewed under this id. */
async function readReview(transaction: NodePgDatabase, id: string): Promise<RiseReviewContent | undefined> {
  const [review] = await transaction.select().from(priceRiseReviews).where(eq(priceRiseReviews.id, id));
  if (!review) return undefined;
  const lines = await transaction.select().from(priceRiseReviewLines).where(eq(priceRiseReviewLines.reviewId, id));
  return { authorId: review.authorId, priceRises: lines.map(({ warehouseId, stockItemId, receiptId, price }) => ({ warehouseId, stockItemId, lastReceiptId: receiptId, price: decimal(price) })) };
}

/** Whether every one of them names a receipt that has brought this item into this warehouse of the scope. */
async function isKnown(transaction: NodePgDatabase, seen: readonly SeenRise[], scope: Scope): Promise<boolean> {
  const rows = await transaction
    .select({ warehouseId: documentVersions.warehouseId, stockItemId: documentLines.stockItemId, receiptId: documents.id })
    .from(documents)
    .innerJoin(documentVersions, and(eq(documentVersions.documentId, documents.id), eq(documentVersions.version, FIRST_VERSION)))
    .innerJoin(documentLines, eq(documentLines.documentVersionId, documentVersions.id))
    .where(and(eq(documents.kind, 'goods_receipt'), inArray(documents.id, [...new Set(seen.map(({ lastReceiptId }) => lastReceiptId))]), warehouseInScope(documentVersions.warehouseId, scope)));
  const known = new Set(rows.map((row) => `${keyOf(row)}/${row.receiptId}`));
  return seen.every((one) => known.has(`${keyOf(one)}/${one.lastReceiptId}`));
}

/** All of them as they are now, or nothing if one of them is not what the person has seen. */
async function findOpen(transaction: NodePgDatabase, clock: VenueClock, scope: Scope, seen: readonly SeenRise[], warehouseIds: readonly string[]): Promise<OpenRise[] | undefined> {
  const { moment: since } = await readFirstShown(transaction, clock);
  const open = await readOpenRises(transaction, since, scope, { warehouseIds, stockItemIds: [...new Set(seen.map(({ stockItemId }) => stockItemId))] });
  const byKey = new Map(open.map((one) => [keyOf(one), one]));
  const found = seen.flatMap((one) => {
    const now = byKey.get(keyOf(one));
    return now && isAsSeen(now, one) ? [now] : [];
  });
  return found.length === seen.length ? found : undefined;
}

export interface RiseReviewRecorderOptions extends Pick<Database, 'inShortTransaction'>, VenueClock {}

export function createRiseReviewRecorder({ inShortTransaction, dayOf, startOf }: RiseReviewRecorderOptions): RecordRiseReview {
  return (review, scope) =>
    inShortTransaction(async (transaction): Promise<ReviewOutcome> => {
      const { id, authorId, priceRises: seen } = review;
      // Before anything is said about an earlier review: it may be one of a venue that is not theirs any more.
      if (!(await isKnown(transaction, seen, scope))) return refuse('not_found');
      await waitForDocument(transaction, id);
      const earlier = await readReview(transaction, id);
      if (earlier) return isSameRiseReview(earlier, review) ? { state: 'repeated' } : refuse<ReviewRefusal>('recorded_differently');

      const warehouseIds = [...new Set(seen.map(({ warehouseId }) => warehouseId))];
      // From here on nobody records or corrects a receipt there, and nobody else reviews one.
      await waitForWarehouses(transaction, warehouseIds);
      const open = await findOpen(transaction, { dayOf, startOf }, scope, seen, warehouseIds);
      if (!open) return refuse('changed_meanwhile');

      await transaction.insert(priceRiseReviews).values({ id, authorId });
      await transaction
        .insert(priceRiseReviewLines)
        .values(open.map(({ warehouseId, stockItemId, lastReceiptId, price }) => ({ reviewId: id, warehouseId, stockItemId, receiptId: lastReceiptId, price: price.toString() })));
      const itemOf = nameItems(await readItems(transaction, [...new Set(open.map(({ stockItemId }) => stockItemId))]));
      const named = await transaction.select({ id: warehouses.id, name: warehouses.name }).from(warehouses).where(inArray(warehouses.id, warehouseIds));
      const nameOfWarehouse = new Map(named.map((warehouse) => [warehouse.id, warehouse.name]));
      await transaction.insert(auditLog).values({
        userId: authorId,
        action: 'price_rise_reviewed',
        content: {
          priceRiseReviewId: id,
          lines: open.map(({ warehouseId, stockItemId, earlierPrice, price, extraCost }) => {
            const { name, unit } = itemOf(stockItemId);
            return { stockItemId, name, unit, warehouseId, warehouseName: nameOfWarehouse.get(warehouseId) ?? '', earlierPrice: earlierPrice.toString(), price: price.toString(), extraCost: extraCost.toString() };
          }),
        },
      });
      return { state: 'recorded' };
    });
}
