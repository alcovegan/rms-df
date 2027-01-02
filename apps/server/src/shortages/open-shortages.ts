import { type Decimal, decimal, findShortages, type FoundCount, LONGEST_RUN_MS, type Scope } from '@rms/domain';
import { and, eq, inArray, type SQL, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';

import { orEverything, warehouseInScope } from '../access/scope.ts';
import { cookings, documentLines, documents, documentVersions, shortageReviewLines, shortageReviews, stockCountDifferences, users } from '../database/schema.ts';
import { FIRST_VERSION } from '../stock/document-versions.ts';

/** One count that a shortage is made of. */
export interface CountOfShortage {
  readonly documentId: string;
  readonly lineNumber: number;
  readonly quantityDifference: string;
}

export interface ReviewedBefore {
  readonly quantity: string;
  readonly userName: string;
  readonly at: string;
}

/** The counts right before or right after a shortage have found so much more than the books. `at`: the last of them. */
interface Surplus {
  readonly quantity: string;
  readonly at: string;
}

/** Something is missing of an item in a warehouse, and nobody has said yet that nothing more is to be done. Moments are ISO 8601 in UTC. */
export interface OpenShortage {
  readonly warehouseId: string;
  readonly stockItemId: string;
  /** The last count of the shortage. */
  readonly countId: string;
  readonly countedAt: string;
  readonly authorId: string;
  readonly quantity: Decimal;
  readonly cost: Decimal;
  readonly since: { readonly at: string; readonly isFirst: boolean };
  readonly previousSurplus: Surplus | null;
  readonly nextSurplus: Surplus | null;
  readonly reviewedBefore: ReviewedBefore | null;
  /** All of them, a surplus too. */
  readonly counts: readonly CountOfShortage[];
}

/** Only these warehouses and these items. */
export interface Wanted {
  readonly warehouseIds: readonly string[];
  readonly stockItemIds: readonly string[];
}

interface FoundRow extends Record<string, unknown>, CountOfShortage {
  readonly warehouseId: string;
  readonly stockItemId: string;
  readonly happenedAt: string;
  readonly authorId: string;
  readonly costDifference: string;
  readonly isReviewed: boolean;
  /** Which piece of the history of its item it belongs to. */
  readonly piece: number;
  /** The last review that it was in, whether that still holds or not. */
  readonly reviewId: string | null;
  readonly reviewOrder: number | null;
  readonly shortageNumber: number | null;
}

function isoOf(moment: SQL | typeof documentVersions.happenedAt | typeof shortageReviews.recordedAt): SQL {
  return sql`to_char(${moment} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;
}

/**
 * What the counts have found, as far as a shortage may follow from it, in the order of happening.
 *
 * Which counts are one shortage only the calculation says. But whatever it finds, no shortage goes over a reviewed count or
 * over a pause that is longer than a run. There the history of an item is cut into pieces, and only these are read: those in
 * which something is missing that nobody has reviewed, the one before, for its surplus and for the beginning of the period, and
 * the one after, for its surplus. Years of counts that have agreed or were reviewed stay in the database.
 *
 * A count is reviewed as long as all counts of the shortage that its last review has covered have still found the same: what was
 * reviewed as one shortage opens as one. Another shortage of the same review stays reviewed.
 */
async function readFound(transaction: NodePgDatabase, scope: Scope, wanted: Wanted | undefined): Promise<FoundRow[]> {
  const [differences, reviewLines] = [stockCountDifferences, shortageReviewLines];
  const isWanted = and(
    warehouseInScope(documentVersions.warehouseId, scope),
    wanted && inArray(documentVersions.warehouseId, [...wanted.warehouseIds]),
    wanted && inArray(documentLines.stockItemId, [...wanted.stockItemIds]),
  );
  const { rows } = await transaction.execute<FoundRow>(sql`
    with last_reviews as (
      select distinct on (${reviewLines.documentId}, ${reviewLines.lineNumber}) ${reviewLines.documentId} as document_id, ${reviewLines.lineNumber} as line_number,
        ${reviewLines.reviewId} as review_id, ${reviewLines.shortageNumber} as shortage_number, ${shortageReviews.recordingOrder} as review_order
      from ${reviewLines} join ${shortageReviews} on ${shortageReviews.id} = ${reviewLines.reviewId}
      order by ${reviewLines.documentId}, ${reviewLines.lineNumber}, ${shortageReviews.recordingOrder} desc
    ),
    changed as (
      select distinct ${reviewLines.reviewId} as review_id, ${documentVersions.warehouseId} as warehouse_id, ${documentLines.stockItemId} as stock_item_id, ${reviewLines.shortageNumber} as shortage_number
      from ${reviewLines}
        join ${differences} on ${differences.documentId} = ${reviewLines.documentId} and ${differences.lineNumber} = ${reviewLines.lineNumber}
          and ${differences.quantityDifference} <> ${reviewLines.quantityDifference}
        join ${documentVersions} on ${documentVersions.documentId} = ${reviewLines.documentId}
        join ${documentLines} on ${documentLines.documentVersionId} = ${documentVersions.id} and ${documentLines.lineNumber} = ${reviewLines.lineNumber}
    ),
    found as (
      select ${documentVersions.warehouseId} as warehouse_id, ${documentLines.stockItemId} as stock_item_id, ${documentVersions.happenedAt} as happened_at, ${documents.recordingOrder} as recording_order,
        ${differences.documentId} as document_id, ${differences.lineNumber} as line_number, ${documentVersions.authorId} as author_id, ${differences.quantityDifference} < 0 as is_missing,
        last_reviews.review_id, last_reviews.review_order, last_reviews.shortage_number
      from ${differences}
        join ${documents} on ${documents.id} = ${differences.documentId}
        join ${documentVersions} on ${documentVersions.documentId} = ${documents.id}
          and not exists (select from ${documentVersions} as newer where newer.document_id = ${documents.id} and newer.version > ${documentVersions.version})
        join ${documentLines} on ${documentLines.documentVersionId} = ${documentVersions.id} and ${documentLines.lineNumber} = ${differences.lineNumber}
        left join last_reviews on last_reviews.document_id = ${differences.documentId} and last_reviews.line_number = ${differences.lineNumber}
      where ${orEverything(isWanted)}
    ),
    judged as (
      select found.*, found.review_id is not null and changed.review_id is null as is_reviewed
      from found left join changed using (review_id, warehouse_id, stock_item_id, shortage_number)
    ),
    cut as (
      select judged.*, is_reviewed or lag(is_reviewed) over history or happened_at - lag(happened_at) over history > ${`${LONGEST_RUN_MS} milliseconds`}::interval as is_beginning
      from judged window history as (partition by warehouse_id, stock_item_id order by happened_at, recording_order)
    ),
    pieces as (
      select cut.*, count(*) filter (where is_beginning) over (partition by warehouse_id, stock_item_id order by happened_at, recording_order) as piece from cut
    ),
    needed as (
      select pieces.*, bool_or(is_missing and not is_reviewed) over (partition by warehouse_id, stock_item_id order by piece range between 1 preceding and 1 following) as is_needed from pieces
    )
    select needed.warehouse_id as "warehouseId", needed.stock_item_id as "stockItemId", needed.document_id as "documentId", needed.line_number as "lineNumber",
      ${isoOf(sql`needed.happened_at`)} as "happenedAt", needed.author_id as "authorId", needed.is_reviewed as "isReviewed", needed.piece::int as piece,
      needed.review_id as "reviewId", needed.review_order::int as "reviewOrder", needed.shortage_number as "shortageNumber",
      ${differences.quantityDifference}::text as "quantityDifference", ${differences.costDifference}::text as "costDifference"
    from needed join ${differences} on ${differences.documentId} = needed.document_id and ${differences.lineNumber} = needed.line_number
    where is_needed
    order by needed.warehouse_id, needed.stock_item_id, needed.happened_at, needed.recording_order`);
  return rows;
}

/** Neighbouring counts of one item in one warehouse, without a hole between them. */
function toHistories(rows: readonly FoundRow[]): FoundRow[][] {
  const histories: FoundRow[][] = [];
  for (const row of rows) {
    const history = histories.at(-1);
    const last = history?.at(-1);
    const isNext = last?.warehouseId === row.warehouseId && last.stockItemId === row.stockItemId && row.piece - last.piece <= 1;
    if (history && isNext) history.push(row);
    else histories.push([row]);
  }
  return histories;
}

function toCount({ happenedAt, quantityDifference, costDifference, isReviewed }: FoundRow): FoundCount {
  return { at: new Date(happenedAt), quantityDifference: decimal(quantityDifference), costDifference: decimal(costDifference), isReviewed };
}

type FoundShortage = Omit<OpenShortage, 'since' | 'reviewedBefore' | 'counts'> & {
  readonly counts: readonly FoundRow[];
  /** The count before it. Undefined if nobody had counted the item yet. */
  readonly before: string | undefined;
};

function toShortages(history: readonly FoundRow[]): FoundShortage[] {
  return findShortages(history.map(toCount)).map(({ first, last, quantity, cost, previousSurplus, nextSurplus }) => {
    const foundAgainAt = nextSurplus && history[nextSurplus.last]?.happenedAt;
    const [counts, before] = [history.slice(first, last + 1), history[first - 1]?.happenedAt];
    const lastCount = counts.at(-1);
    if (!lastCount) throw new Error('A shortage is made of counts');
    const { warehouseId, stockItemId, documentId, happenedAt, authorId } = lastCount;
    return {
      warehouseId,
      stockItemId,
      countId: documentId,
      countedAt: happenedAt,
      authorId,
      quantity,
      cost,
      previousSurplus: previousSurplus && before !== undefined ? { quantity: previousSurplus.toString(), at: before } : null,
      nextSurplus: nextSurplus && foundAgainAt !== undefined ? { quantity: nextSurplus.quantity.toString(), at: foundAgainAt } : null,
      counts,
      before,
    };
  });
}

function placeOf({ warehouseId, stockItemId }: Pick<OpenShortage, 'warehouseId' | 'stockItemId'>): string {
  return `${warehouseId}/${stockItemId}`;
}

/** When something was brought there for the first time. What a cooking has taken had been there before. */
async function readFirstMoments(transaction: NodePgDatabase, shortages: readonly FoundShortage[]): Promise<ReadonlyMap<string, string>> {
  if (shortages.length === 0) return new Map();
  const warehouseIds = [...new Set(shortages.map(({ warehouseId }) => warehouseId))];
  const stockItemIds = [...new Set(shortages.map(({ stockItemId }) => stockItemId))];
  const { rows } = await transaction.execute<{ readonly warehouseId: string; readonly stockItemId: string; readonly at: string }>(sql`
    with brought as (
      select ${documentVersions.warehouseId} as warehouse_id, ${documentLines.stockItemId} as stock_item_id, ${documentVersions.happenedAt} as happened_at
      from ${documentLines}
        join ${documentVersions} on ${documentVersions.id} = ${documentLines.documentVersionId}
        join ${documents} on ${documents.id} = ${documentVersions.documentId}
      where ${documents.kind} in ('goods_receipt', 'stocktake') and ${inArray(documentVersions.warehouseId, warehouseIds)} and ${inArray(documentLines.stockItemId, stockItemIds)}
      union all
      select ${documentVersions.warehouseId}, ${cookings.preparationId}, ${documentVersions.happenedAt}
      from ${cookings} join ${documentVersions} on ${documentVersions.id} = ${cookings.documentVersionId}
      where ${inArray(documentVersions.warehouseId, warehouseIds)} and ${inArray(cookings.preparationId, stockItemIds)}
    )
    select warehouse_id as "warehouseId", stock_item_id as "stockItemId", ${isoOf(sql`min(happened_at)`)} as at from brought group by warehouse_id, stock_item_id`);
  return new Map(rows.map((row) => [placeOf(row), row.at]));
}

/** One shortage of one review. */
function reviewedKeyOf(place: Pick<OpenShortage, 'warehouseId' | 'stockItemId'>, reviewId: string | null, shortageNumber: number | null): string {
  return `${reviewId}/${placeOf(place)}/${shortageNumber}`;
}

/** The last review that any of these counts was in. */
function lastReviewOf(counts: readonly FoundRow[]): string | undefined {
  const [last] = counts.filter(({ reviewId }) => reviewId !== null).toSorted((one, other) => Number(other.reviewOrder) - Number(one.reviewOrder));
  return last && reviewedKeyOf(last, last.reviewId, last.shortageNumber);
}

/** What was reviewed then, by its key. */
async function readReviewed(transaction: NodePgDatabase, shortages: readonly FoundShortage[]): Promise<ReadonlyMap<string, ReviewedBefore>> {
  const ids = [...new Set(shortages.flatMap(({ counts }) => counts.flatMap(({ reviewId }) => reviewId ?? [])))];
  if (ids.length === 0) return new Map();
  const rows = await transaction
    .select({
      reviewId: shortageReviews.id,
      warehouseId: documentVersions.warehouseId,
      stockItemId: documentLines.stockItemId,
      shortageNumber: shortageReviewLines.shortageNumber,
      difference: sql<string>`sum(${shortageReviewLines.quantityDifference})::text`,
      userName: users.name,
      at: sql<string>`${isoOf(shortageReviews.recordedAt)}`,
    })
    .from(shortageReviews)
    .innerJoin(shortageReviewLines, eq(shortageReviewLines.reviewId, shortageReviews.id))
    .innerJoin(documentVersions, and(eq(documentVersions.documentId, shortageReviewLines.documentId), eq(documentVersions.version, FIRST_VERSION)))
    .innerJoin(documentLines, and(eq(documentLines.documentVersionId, documentVersions.id), eq(documentLines.lineNumber, shortageReviewLines.lineNumber)))
    .innerJoin(users, eq(users.id, shortageReviews.authorId))
    .where(inArray(shortageReviews.id, ids))
    .groupBy(shortageReviews.id, documentVersions.warehouseId, documentLines.stockItemId, shortageReviewLines.shortageNumber, users.name);
  return new Map(rows.map(({ reviewId, shortageNumber, difference, userName, at, ...place }) => [reviewedKeyOf(place, reviewId, shortageNumber), { quantity: decimal('0').minus(difference).toString(), userName, at }]));
}

/** Everything that is missing in the scope and that nobody has reviewed as it is now. The caller sees to it that all of it is of one moment. */
export async function readOpenShortages(transaction: NodePgDatabase, scope: Scope, wanted?: Wanted): Promise<OpenShortage[]> {
  const found = toHistories(await readFound(transaction, scope, wanted)).flatMap(toShortages);
  const firstMoments = await readFirstMoments(transaction, found.filter(({ before }) => before === undefined));
  const reviewed = await readReviewed(transaction, found);
  return found.map(({ before, ...shortage }) => {
    const at = before ?? firstMoments.get(placeOf(shortage));
    if (at === undefined) throw new Error(`Nothing has ever brought the item ${shortage.stockItemId} into the warehouse ${shortage.warehouseId}, but somebody has counted it`);
    const review = lastReviewOf(shortage.counts);
    return { ...shortage, since: { at, isFirst: before === undefined }, reviewedBefore: (review !== undefined && reviewed.get(review)) || null };
  });
}
