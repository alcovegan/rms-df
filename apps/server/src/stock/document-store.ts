import { decimal, type MovementKind, type MovementRefusal, type RecordedMovement, recordMovements } from '@rms/domain';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';

import type { Database } from '../database/database.ts';
import {
  type AuditAction,
  auditLog,
  documentLines,
  documents,
  documentVersions,
  stockBalances,
  stockItems,
  type StoredBalance,
  warehouses,
} from '../database/schema.ts';
import { describeStock, type NamedItem, type StockRow, toStoredBalances } from './balances.ts';
import { type DocumentContent, isSameContent, type RecordedDocument } from './document-content.ts';
import { readMovements, waitForDocument, waitForWarehouse } from './warehouse-ledger.ts';

const FIRST_VERSION = 1;
/** The clock of the author may be a little fast. */
const MOST_MINUTES_AHEAD = 5;
/** Until the database has given a document its place, it comes after all the others. */
const LAST = Number.MAX_SAFE_INTEGER;

const ACTIONS: Readonly<Record<MovementKind, AuditAction>> = {
  goods_receipt: 'goods_receipt_recorded',
  stocktake: 'stocktake_recorded',
};

export type DocumentRefusal = MovementRefusal | 'recorded_differently' | 'happens_later' | 'not_found';

export type RecordingOutcome =
  /** `repeated`: it had been there already, and this is the answer that was given then. */
  | { readonly state: 'recorded' | 'repeated'; readonly items: readonly StockRow[] }
  | { readonly state: 'refused'; readonly reason: DocumentRefusal };

/**
 * Records a document together with everything that follows from it, or nothing at all. If it rejects, nobody knows
 * whether the document is recorded. The same document may be sent again then.
 */
export type RecordDocument = (document: RecordedDocument) => Promise<RecordingOutcome>;

function refuse(reason: DocumentRefusal): RecordingOutcome {
  return { state: 'refused', reason };
}

interface EarlierRecording {
  readonly content: DocumentContent;
  readonly answeredStock: readonly StoredBalance[];
}

/** The document as it was sent the first time. */
async function findEarlierRecording(transaction: NodePgDatabase, id: string): Promise<EarlierRecording | undefined> {
  const [row] = await transaction
    .select({ kind: documents.kind, version: documentVersions })
    .from(documents)
    .innerJoin(documentVersions, eq(documentVersions.documentId, documents.id))
    .where(and(eq(documents.id, id), eq(documentVersions.version, FIRST_VERSION)));
  if (!row) return undefined;
  const lines = await transaction
    .select()
    .from(documentLines)
    .where(eq(documentLines.documentVersionId, row.version.id))
    .orderBy(asc(documentLines.lineNumber));
  const { warehouseId, authorId, happenedAt, answeredStock } = row.version;
  return {
    content: {
      kind: row.kind,
      warehouseId,
      authorId,
      happenedAt,
      lines: lines.map(({ stockItemId, quantity, price }) => ({
        stockItemId,
        quantity: decimal(quantity),
        price: decimal(price),
      })),
    },
    answeredStock,
  };
}

/** By name, as the stock is shown. */
function readItems(transaction: NodePgDatabase, ids: readonly string[]): Promise<NamedItem[]> {
  return transaction
    .select()
    .from(stockItems)
    .where(inArray(stockItems.id, [...ids]))
    .orderBy(asc(stockItems.name), asc(stockItems.id));
}

async function readWarehouse(transaction: NodePgDatabase, id: string, happenedAt: Date) {
  const { rows } = await transaction.execute<{ isTooLate: boolean; warehouseName: string | null }>(sql`
    select ${happenedAt.toISOString()}::timestamptz > clock_timestamp() + make_interval(mins => ${MOST_MINUTES_AHEAD}) as "isTooLate",
      (select ${warehouses.name} from ${warehouses} where ${warehouses.id} = ${id}) as "warehouseName"`);
  const [row] = rows;
  if (!row) throw new Error('The database has not told its time');
  return row;
}

async function writeDocument(
  transaction: NodePgDatabase,
  { id, kind, lines, ...content }: RecordedDocument,
  answeredStock: readonly StoredBalance[],
): Promise<void> {
  await transaction.insert(documents).values({ id, kind });
  const [version] = await transaction
    .insert(documentVersions)
    .values({ ...content, documentId: id, version: FIRST_VERSION, answeredStock })
    .returning({ id: documentVersions.id });
  if (!version) throw new Error('The database has not returned the new version');
  await transaction.insert(documentLines).values(
    lines.map(({ stockItemId, quantity, price }, index) => ({
      documentVersionId: version.id,
      lineNumber: index + 1,
      stockItemId,
      quantity: quantity.toString(),
      price: price.toString(),
    })),
  );
}

async function writeBalances(transaction: NodePgDatabase, warehouseId: string, balances: readonly StoredBalance[]): Promise<void> {
  await transaction
    .insert(stockBalances)
    .values(balances.map((balance) => ({ warehouseId, ...balance })))
    .onConflictDoUpdate({
      target: [stockBalances.warehouseId, stockBalances.stockItemId],
      set: { quantity: sql`excluded.quantity`, cost: sql`excluded.cost` },
    });
}

async function writeAuditEntry(
  transaction: NodePgDatabase,
  { id, kind, authorId, happenedAt, lines }: RecordedDocument,
  warehouseName: string,
  items: readonly NamedItem[],
): Promise<void> {
  const byId = new Map(items.map((item) => [item.id, item]));
  const describedLines = lines.map(({ stockItemId, quantity, price }) => {
    const item = byId.get(stockItemId);
    if (!item) throw new Error(`There is no name for the item ${stockItemId}`);
    return { stockItemId, name: item.name, unit: item.unit, quantity: quantity.toString(), price: price.toString() };
  });
  await transaction.insert(auditLog).values({
    userId: authorId,
    action: ACTIONS[kind],
    documentId: id,
    content: { warehouseName, happenedAt: happenedAt.toISOString(), lines: describedLines },
  });
}

function toMovements({ kind, happenedAt, lines }: DocumentContent): RecordedMovement[] {
  return lines.map((line, index) => ({ ...line, kind, happenedAt, recordingOrder: LAST, lineNumber: index + 1 }));
}

export function createDocumentRecorder({ inShortTransaction }: Pick<Database, 'inShortTransaction'>): RecordDocument {
  return (document) =>
    inShortTransaction(async (transaction) => {
      const { id, warehouseId, happenedAt } = document;
      const itemIds = [...new Set(document.lines.map(({ stockItemId }) => stockItemId))];

      await waitForDocument(transaction, id);
      const earlier = await findEarlierRecording(transaction, id);
      if (earlier) {
        if (!isSameContent(earlier.content, document)) return refuse('recorded_differently');
        return { state: 'repeated', items: describeStock(await readItems(transaction, itemIds), earlier.answeredStock) };
      }

      await waitForWarehouse(transaction, warehouseId);
      const { isTooLate, warehouseName } = await readWarehouse(transaction, warehouseId, happenedAt);
      if (isTooLate) return refuse('happens_later');
      const items = await readItems(transaction, itemIds);
      if (warehouseName === null || items.length < itemIds.length) return refuse('not_found');

      const { refusal, balances } = recordMovements(await readMovements(transaction, warehouseId, itemIds), toMovements(document));
      if (refusal !== undefined) return refuse(refusal);

      const stored = toStoredBalances(balances);
      await writeDocument(transaction, document, stored);
      await writeBalances(transaction, warehouseId, stored);
      await writeAuditEntry(transaction, document, warehouseName, items);
      return { state: 'recorded', items: describeStock(items, stored) };
    });
}
