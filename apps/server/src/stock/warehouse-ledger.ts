import { decimal, type RecordedMovement } from '@rms/domain';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';

import { documentLines, documents, documentVersions } from '../database/schema.ts';

/** Two kinds of turns. The numbers only have to differ from each other. */
const DOCUMENT_TURN = 1;
const WAREHOUSE_TURN = 2;

/*
 * Turns are taken with advisory locks and not with locks of rows: those need the right to update the table. PostgreSQL
 * gives the turn back at the end of the transaction. Whoever needs both takes the document first, so nobody waits in a
 * circle.
 */

/** From here on nobody else records a document with this id. */
export async function waitForDocument(transaction: NodePgDatabase, id: string): Promise<void> {
  await transaction.execute(sql`select pg_advisory_xact_lock(${DOCUMENT_TURN}, hashtext(${id}))`);
}

/** From here on the documents and the balances of the warehouse belong to this transaction alone. */
export async function waitForWarehouse(transaction: NodePgDatabase, id: string): Promise<void> {
  await transaction.execute(sql`select pg_advisory_xact_lock(${WAREHOUSE_TURN}, hashtext(${id}))`);
}

/**
 * Everything that has happened to the items in the warehouse, in no order. Without `stockItemIds`: to all of them.
 * Every document has one version so far. With corrections (S22) only the last one will count.
 */
export async function readMovements(
  transaction: NodePgDatabase,
  warehouseId: string,
  stockItemIds?: readonly string[],
): Promise<RecordedMovement[]> {
  const rows = await transaction
    .select({
      kind: documents.kind,
      recordingOrder: documents.recordingOrder,
      happenedAt: documentVersions.happenedAt,
      lineNumber: documentLines.lineNumber,
      stockItemId: documentLines.stockItemId,
      quantity: documentLines.quantity,
      price: documentLines.price,
    })
    .from(documentLines)
    .innerJoin(documentVersions, eq(documentVersions.id, documentLines.documentVersionId))
    .innerJoin(documents, eq(documents.id, documentVersions.documentId))
    .where(
      and(
        eq(documentVersions.warehouseId, warehouseId),
        stockItemIds ? inArray(documentLines.stockItemId, [...stockItemIds]) : undefined,
      ),
    );
  return rows.map((row) => ({ ...row, quantity: decimal(row.quantity), price: decimal(row.price) }));
}
