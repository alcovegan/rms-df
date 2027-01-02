import { decimal, type Scope } from '@rms/domain';
import { and, asc, eq, inArray } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';

import { warehouseInScope } from '../access/scope.ts';
import type { Database } from '../database/database.ts';
import { auditLog, documentLines, documents, documentVersions, shortageReviewLines, shortageReviews, warehouses } from '../database/schema.ts';
import { waitForDocument, waitForWarehouses } from '../database/turns.ts';
import { refuse, type Refused } from '../stock/document-store.ts';
import { FIRST_VERSION, nameItems, readItems } from '../stock/document-versions.ts';
import { type OpenShortage, readOpenShortages } from './open-shortages.ts';
import { isSameReview, keyOf, type ReviewContent, type ReviewToRecord, type SeenShortage } from './review-body.ts';

export type ReviewRefusal =
  | 'recorded_differently'
  | 'not_found'
  /** One of the shortages is not open with this quantity: something came late, or somebody else was faster. */
  | 'changed_meanwhile';

export type ReviewOutcome = { readonly state: 'recorded' | 'repeated' } | Refused<ReviewRefusal>;

/**
 * Records a review of all these shortages together with its entry of the audit log or nothing at all. The same one may be sent again. A
 * count that is not in the scope is not found, and then nothing is recorded, also if all the others are.
 */
export type RecordReview = (review: ReviewToRecord, scope: Scope) => Promise<ReviewOutcome>;

/** What was reviewed under this id. */
async function readReview(transaction: NodePgDatabase, id: string): Promise<ReviewContent | undefined> {
  const [review] = await transaction.select().from(shortageReviews).where(eq(shortageReviews.id, id));
  if (!review) return undefined;
  const rows = await transaction
    .select({ number: shortageReviewLines.shortageNumber, warehouseId: documentVersions.warehouseId, countId: shortageReviewLines.documentId, stockItemId: documentLines.stockItemId, difference: shortageReviewLines.quantityDifference })
    .from(shortageReviewLines)
    .innerJoin(documents, eq(documents.id, shortageReviewLines.documentId))
    .innerJoin(documentVersions, and(eq(documentVersions.documentId, documents.id), eq(documentVersions.version, FIRST_VERSION)))
    .innerJoin(documentLines, and(eq(documentLines.documentVersionId, documentVersions.id), eq(documentLines.lineNumber, shortageReviewLines.lineNumber)))
    .where(eq(shortageReviewLines.reviewId, id))
    .orderBy(asc(documentVersions.happenedAt), asc(documents.recordingOrder));
  const shortages = [...Map.groupBy(rows, ({ number, warehouseId, stockItemId }) => `${warehouseId}/${stockItemId}/${number}`).values()].flatMap((counts): SeenShortage[] => {
    const last = counts.at(-1);
    return last ? [{ countId: last.countId, stockItemId: last.stockItemId, quantity: counts.reduce((rest, { difference }) => rest.minus(difference), decimal('0')) }] : [];
  });
  return { authorId: review.authorId, shortages };
}

/** Where the counts have happened, or nothing if one of them is no count of the scope or has not counted the item. */
async function findWarehouses(transaction: NodePgDatabase, shortages: readonly SeenShortage[], scope: Scope): Promise<string[] | undefined> {
  const rows = await transaction
    .select({ countId: documents.id, warehouseId: documentVersions.warehouseId, stockItemId: documentLines.stockItemId })
    .from(documents)
    .innerJoin(documentVersions, eq(documentVersions.documentId, documents.id))
    .innerJoin(documentLines, eq(documentLines.documentVersionId, documentVersions.id))
    .where(and(eq(documents.kind, 'stock_count'), inArray(documents.id, [...new Set(shortages.map(({ countId }) => countId))]), warehouseInScope(documentVersions.warehouseId, scope)));
  const counted = new Set(rows.map(keyOf));
  return shortages.every((one) => counted.has(keyOf(one))) ? [...new Set(rows.map(({ warehouseId }) => warehouseId))] : undefined;
}

/** All of them as they are now, or nothing if one of them is not what the person has seen. */
async function findOpen(transaction: NodePgDatabase, scope: Scope, warehouseIds: readonly string[], seen: readonly SeenShortage[]): Promise<OpenShortage[] | undefined> {
  const open = await readOpenShortages(transaction, scope, { warehouseIds, stockItemIds: [...new Set(seen.map(({ stockItemId }) => stockItemId))] });
  const byKey = new Map(open.map((one) => [keyOf(one), one]));
  const found = seen.flatMap((one) => {
    const now = byKey.get(keyOf(one));
    return now?.quantity.toString() === one.quantity.toString() ? [now] : [];
  });
  return found.length === seen.length ? found : undefined;
}

/** 1 for the first shortage of its item in its warehouse, 2 for the next one. */
function numberShortages(open: readonly OpenShortage[]): { readonly shortage: OpenShortage; readonly number: number }[] {
  const counted = new Map<string, number>();
  return open.map((shortage) => {
    const place = `${shortage.warehouseId}/${shortage.stockItemId}`;
    const number = (counted.get(place) ?? 0) + 1;
    counted.set(place, number);
    return { shortage, number };
  });
}

export function createReviewRecorder({ inShortTransaction }: Pick<Database, 'inShortTransaction'>): RecordReview {
  return (review, scope) =>
    inShortTransaction(async (transaction): Promise<ReviewOutcome> => {
      const { id, authorId, shortages: seen } = review;
      // Before anything is said about an earlier review: it may be one of a venue that is not theirs any more.
      const warehouseIds = await findWarehouses(transaction, seen, scope);
      if (!warehouseIds) return refuse('not_found');
      await waitForDocument(transaction, id);
      const earlier = await readReview(transaction, id);
      if (earlier) return isSameReview(earlier, review) ? { state: 'repeated' } : refuse('recorded_differently');

      // From here on nobody changes what these counts have found, and nobody else reviews it.
      await waitForWarehouses(transaction, warehouseIds);
      const open = await findOpen(transaction, scope, warehouseIds, seen);
      if (!open) return refuse('changed_meanwhile');

      await transaction.insert(shortageReviews).values({ id, authorId });
      await transaction.insert(shortageReviewLines).values(
        numberShortages(open).flatMap(({ shortage, number }) =>
          shortage.counts.map(({ documentId, lineNumber, quantityDifference }) => ({ reviewId: id, documentId, lineNumber, shortageNumber: number, quantityDifference })),
        ),
      );
      const itemOf = nameItems(await readItems(transaction, [...new Set(open.map(({ stockItemId }) => stockItemId))]));
      const named = await transaction.select({ id: warehouses.id, name: warehouses.name }).from(warehouses).where(inArray(warehouses.id, warehouseIds));
      const nameOfWarehouse = new Map(named.map(({ id: warehouseId, name }) => [warehouseId, name]));
      await transaction.insert(auditLog).values({
        userId: authorId,
        action: 'shortage_reviewed',
        content: {
          shortageReviewId: id,
          lines: open.map(({ stockItemId, warehouseId, quantity, cost, countedAt }) => {
            const { name, unit } = itemOf(stockItemId);
            return { stockItemId, name, unit, quantity: quantity.toString(), cost: cost.toString(), warehouseId, warehouseName: nameOfWarehouse.get(warehouseId) ?? '', countedAt };
          }),
        },
      });
      return { state: 'recorded' };
    });
}
