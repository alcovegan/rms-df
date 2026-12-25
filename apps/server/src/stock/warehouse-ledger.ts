import { decimal, type RecordedMovement, type WarehouseEntry } from '@rms/domain';
import { eq, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';

import { cookings, documentLines, documents, documentVersions } from '../database/schema.ts';

/** Of every version there is, only the one in force counts. */
const IS_IN_FORCE = sql`not exists (
  select from ${documentVersions} as newer
  where newer.document_id = ${documentVersions.documentId} and newer.version > ${documentVersions.version})`;

/** Of the lines of a document. */
type LedgerRow = Awaited<ReturnType<typeof readRows>>[number];

function readRows(transaction: NodePgDatabase, warehouseId: string) {
  return transaction
    .select({
      kind: documents.kind,
      recordingOrder: documents.recordingOrder,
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
    .where(sql`${eq(documentVersions.warehouseId, warehouseId)} and ${IS_IN_FORCE}`);
}

function toEntries(rows: readonly LedgerRow[]): WarehouseEntry[] {
  const [first] = rows;
  if (!first) return [];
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

/** Everything that has happened in the warehouse, in no order. */
export async function readEntries(transaction: NodePgDatabase, warehouseId: string): Promise<WarehouseEntry[]> {
  const rows = await readRows(transaction, warehouseId);
  return [...Map.groupBy(rows, ({ recordingOrder }) => recordingOrder).values()].flatMap(toEntries);
}
