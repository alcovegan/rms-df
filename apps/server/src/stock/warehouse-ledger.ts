import { decimal, type HistoryEntry, type RecordedCount, type RecordedMovement, type RecordedSale, type WarehouseEntry } from '@rms/domain';
import { and, eq, gte, lt, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';

import { cookings, documentLines, documents, documentVersions } from '../database/schema.ts';
import { type CostedSale, type Period, readSales, toSaleEntry } from './costed-sales.ts';

/** Of every version there is, only the one in force counts. */
export const IS_IN_FORCE = sql`not exists (
  select from ${documentVersions} as newer
  where newer.document_id = ${documentVersions.documentId} and newer.version > ${documentVersions.version})`;

/** Of the lines of a document. */
type LedgerRow = Awaited<ReturnType<typeof readRows>>[number];

function readRows(transaction: NodePgDatabase, warehouseId: string, { since, until }: Period) {
  return transaction
    .select({
      documentId: documents.id,
      kind: documents.kind,
      recordingOrder: documents.recordingOrder,
      version: documentVersions.version,
      happenedAt: documentVersions.happenedAt,
      lineNumber: documentLines.lineNumber,
      stockItemId: documentLines.stockItemId,
      quantity: documentLines.quantity,
      price: documentLines.price,
      preparationId: cookings.preparationId,
      made: cookings.quantity,
    })
    .from(documentLines)
    .innerJoin(documentVersions, eq(documentVersions.id, documentLines.documentVersionId))
    .innerJoin(documents, eq(documents.id, documentVersions.documentId))
    .leftJoin(cookings, eq(cookings.documentVersionId, documentVersions.id))
    .where(and(eq(documentVersions.warehouseId, warehouseId), since && gte(documentVersions.happenedAt, since), until && lt(documentVersions.happenedAt, until), IS_IN_FORCE));
}

function toCountEntry({ kind, happenedAt, recordingOrder, lineNumber, stockItemId, quantity }: LedgerRow): RecordedCount[] {
  return kind === 'stock_count' ? [{ kind, happenedAt, recordingOrder, lineNumber, stockItemId, quantity: decimal(quantity) }] : [];
}

/** Of a document that brings something in or makes something. */
function toEntries(rows: readonly LedgerRow[]): WarehouseEntry[] {
  const [first] = rows;
  if (!first || first.kind === 'stock_count') return [];
  const { kind, happenedAt, recordingOrder, preparationId, made } = first;
  const lines = rows.toSorted((one, other) => one.lineNumber - other.lineNumber);
  if (kind !== 'cooking') {
    return lines.map(({ lineNumber, stockItemId, quantity, price }): RecordedMovement => {
      if (price === null) throw new Error(`A line of the document number ${recordingOrder} has no price`);
      return { kind, happenedAt, recordingOrder, lineNumber, stockItemId, quantity: decimal(quantity), price: decimal(price) };
    });
  }
  if (preparationId === null || made === null) throw new Error(`The cooking number ${recordingOrder} has made nothing`);
  const ingredients = lines.map(({ stockItemId, quantity }) => ({ stockItemId, quantity: decimal(quantity) }));
  return [{ kind, happenedAt, recordingOrder, lineNumber: 1, stockItemId: preparationId, quantity: decimal(made), ingredients }];
}

/** What a kept state remembers of one row that was calculated, so that it is noticed if the rows are not the same any more. */
export interface CountedRow {
  readonly happenedAt: Date;
  /** How many versions the document has. The numbers of its versions have no gaps. */
  readonly versions?: number;
  /** Of a sale. */
  readonly rowOrder?: number;
}

export interface Ledger {
  /** Documents and sales, in no order. */
  readonly entries: readonly HistoryEntry[];
  /** Every line of a count among them, with the id of the count. */
  readonly counts: ReadonlyMap<RecordedCount, string>;
  /** The row of every sale among them. */
  readonly sales: ReadonlyMap<RecordedSale, CostedSale>;
  /** Everything that was read, also sales that take nothing. */
  readonly counted: readonly CountedRow[];
}

/** Everything that has happened in the warehouse, or only what belongs to the period. */
export async function readLedger(transaction: NodePgDatabase, warehouseId: string, period: Period = {}): Promise<Ledger> {
  const [rows, soldRows] = [await readRows(transaction, warehouseId, period), await readSales(transaction, warehouseId, period)];
  const documentRows = [...Map.groupBy(rows, ({ recordingOrder }) => recordingOrder).values()];
  const sales = new Map(soldRows.flatMap((row) => {
    const entry = toSaleEntry(row);
    return entry ? [[entry, row] as const] : [];
  }));
  const counts = new Map(rows.flatMap((row) => toCountEntry(row).map((entry) => [entry, row.documentId] as const)));
  return {
    entries: [...documentRows.flatMap(toEntries), ...counts.keys(), ...sales.keys()],
    counts,
    sales,
    counted: [
      ...documentRows.flatMap(([first]) => (first ? [{ happenedAt: first.happenedAt, versions: first.version }] : [])),
      ...soldRows.map(({ soldAt, rowOrder }) => ({ happenedAt: soldAt, rowOrder })),
    ],
  };
}
