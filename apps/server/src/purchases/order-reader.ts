import { decimal, type Scope } from '@rms/domain';
import { aliasedTable, and, asc, desc, eq, inArray, isNotNull, notExists, or, type SQL, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';

import { warehouseInScope } from '../access/scope.ts';
import type { Database } from '../database/database.ts';
import {
  documentLines,
  documents,
  documentVersions,
  purchaseOrderLines,
  purchaseOrders,
  stockItems,
  suppliers,
  type Unit,
  users,
  warehouses,
} from '../database/schema.ts';
import { FIRST_VERSION } from '../stock/document-versions.ts';
import { describeOrder, type ShownOrder, type StoredReceipt } from './shown-order.ts';

/** What the API shows of the orders that somebody has received and of the receipts without an order. The rest stays in the database. */
const SHOWN = 100;

export interface OffAgreementReceipt {
  readonly documentId: string;
  /** ISO 8601 in UTC. */
  readonly happenedAt: string;
  readonly userName: string;
  readonly warehouseName: string;
  /** With the prices in force. */
  readonly lines: { readonly name: string; readonly unit: Unit; readonly quantity: string; readonly price: string }[];
}

/** An order belongs to the venue of its warehouse, and so does everything that has come for it. */
export interface OrderReader {
  /** All orders that wait, and of the received ones those that have got something last. The newest order first. */
  readonly readOrders: (scope: Scope) => Promise<ShownOrder[]>;
  /** Undefined if there is no such order in the scope. */
  readonly readOrder: (id: string, scope: Scope) => Promise<ShownOrder | undefined>;
  /** The last recorded first. */
  readonly readOffAgreementReceipts: (scope: Scope) => Promise<OffAgreementReceipt[]>;
}

/** One parameter, however many ids there are. */
function isAmong(column: SQL.Aliased | Parameters<typeof eq>[0], ids: readonly string[]): SQL {
  return sql`${column} = any(${sql.param(ids)}::uuid[])`;
}

const receipt = aliasedTable(documentVersions, 'receipt');
const laterReceipt = aliasedTable(documentVersions, 'later_receipt');
const firstVersion = aliasedTable(documentVersions, 'first_version');

/**
 * All that wait and the last ones that have got something. An order is looked up by the first versions of its receipts:
 * a corrected price is no delivery. Both questions are answered from the indexes of `document_versions`.
 */
function isShownInList(database: NodePgDatabase, scope: Scope): SQL | undefined {
  const received = database
    .select({ found: sql`1` })
    .from(receipt)
    // The second condition says nothing new, but only with it PostgreSQL may use the index of these receipts alone.
    .where(and(eq(receipt.purchaseOrderId, purchaseOrders.id), isNotNull(receipt.purchaseOrderId)));
  const later = database
    .select({ found: sql`1` })
    .from(laterReceipt)
    .where(
      and(
        eq(laterReceipt.purchaseOrderId, receipt.purchaseOrderId),
        eq(laterReceipt.version, FIRST_VERSION),
        sql`(${laterReceipt.recordedAt}, ${laterReceipt.id}) > (${receipt.recordedAt}, ${receipt.id})`,
      ),
    );
  const lastReceived = database
    .select({ id: receipt.purchaseOrderId })
    .from(receipt)
    .where(and(isNotNull(receipt.purchaseOrderId), sql`${receipt.version} = 1`, notExists(later), warehouseInScope(receipt.warehouseId, scope)))
    .orderBy(desc(receipt.recordedAt))
    .limit(SHOWN);
  return or(notExists(received), inArray(purchaseOrders.id, lastReceived));
}

/** The lines in force of some versions of documents, by the version. */
async function readLines(database: NodePgDatabase, versionIds: readonly string[]) {
  const rows = await database
    .select({
      versionId: documentLines.documentVersionId,
      stockItemId: documentLines.stockItemId,
      name: stockItems.name,
      unit: stockItems.unit,
      quantity: documentLines.quantity,
      price: documentLines.price,
    })
    .from(documentLines)
    .innerJoin(stockItems, eq(stockItems.id, documentLines.stockItemId))
    .where(isAmong(documentLines.documentVersionId, versionIds))
    .orderBy(asc(documentLines.lineNumber));
  const priced = rows.map(({ price, ...line }) => {
    if (price === null) throw new Error(`A line of the version ${line.versionId} has no price`);
    return { ...line, price };
  });
  return Map.groupBy(priced, ({ versionId }) => versionId);
}

/** What has come for some orders, by the order. */
async function readReceipts(database: NodePgDatabase, orderIds: readonly string[]): Promise<ReadonlyMap<string | null, StoredReceipt[]>> {
  const versions = await database
    .selectDistinctOn([documentVersions.documentId], {
      versionId: documentVersions.id,
      orderId: documentVersions.purchaseOrderId,
      documentId: documentVersions.documentId,
      happenedAt: documentVersions.happenedAt,
      recordingOrder: documents.recordingOrder,
      userName: users.name,
    })
    .from(documentVersions)
    .innerJoin(documents, eq(documents.id, documentVersions.documentId))
    .innerJoin(firstVersion, and(eq(firstVersion.documentId, documentVersions.documentId), eq(firstVersion.version, FIRST_VERSION)))
    .innerJoin(users, eq(users.id, firstVersion.authorId))
    .where(isAmong(documentVersions.purchaseOrderId, orderIds))
    .orderBy(asc(documentVersions.documentId), desc(documentVersions.version));
  const lines = await readLines(database, versions.map(({ versionId }) => versionId));
  return Map.groupBy(
    versions.map(({ versionId, ...facts }) => ({ ...facts, lines: lines.get(versionId) ?? [] })),
    ({ orderId }) => orderId,
  );
}

/** Four questions, however many orders there are. */
async function readOrdersWhere(database: NodePgDatabase, scope: Scope, condition: SQL | undefined): Promise<ShownOrder[]> {
  const orders = await database
    .select({
      id: purchaseOrders.id,
      recordedAt: purchaseOrders.recordedAt,
      userName: users.name,
      supplier: { id: suppliers.id, name: suppliers.name },
      warehouse: { id: warehouses.id, name: warehouses.name, venueId: warehouses.venueId },
    })
    .from(purchaseOrders)
    .innerJoin(users, eq(users.id, purchaseOrders.authorId))
    .innerJoin(suppliers, eq(suppliers.id, purchaseOrders.supplierId))
    .innerJoin(warehouses, eq(warehouses.id, purchaseOrders.warehouseId))
    .where(and(warehouseInScope(purchaseOrders.warehouseId, scope), condition))
    .orderBy(desc(purchaseOrders.recordingOrder));
  if (orders.length === 0) return [];
  const ids = orders.map(({ id }) => id);
  const lines = await database
    .select({
      orderId: purchaseOrderLines.purchaseOrderId,
      stockItemId: purchaseOrderLines.stockItemId,
      name: stockItems.name,
      unit: stockItems.unit,
      quantity: purchaseOrderLines.quantity,
      agreedPrice: purchaseOrderLines.agreedPrice,
    })
    .from(purchaseOrderLines)
    .innerJoin(stockItems, eq(stockItems.id, purchaseOrderLines.stockItemId))
    .where(isAmong(purchaseOrderLines.purchaseOrderId, ids))
    .orderBy(asc(purchaseOrderLines.lineNumber));
  const linesOf = Map.groupBy(lines, ({ orderId }) => orderId);
  const receiptsOf = await readReceipts(database, ids);
  return orders.map(({ recordedAt, ...facts }) =>
    describeOrder({ ...facts, at: recordedAt.toISOString(), lines: linesOf.get(facts.id) ?? [], receipts: receiptsOf.get(facts.id) ?? [] }),
  );
}

async function readOffAgreement(database: NodePgDatabase, scope: Scope): Promise<OffAgreementReceipt[]> {
  const receipts = await database
    .select({ documentId: receipt.documentId, happenedAt: receipt.happenedAt, userName: users.name, warehouseName: warehouses.name })
    .from(receipt)
    .innerJoin(users, eq(users.id, receipt.authorId))
    .innerJoin(warehouses, eq(warehouses.id, receipt.warehouseId))
    .where(and(eq(receipt.isOffAgreement, true), sql`${receipt.version} = 1`, warehouseInScope(receipt.warehouseId, scope)))
    .orderBy(desc(receipt.recordedAt))
    .limit(SHOWN);
  const lastVersions = await database
    .selectDistinctOn([documentVersions.documentId], { documentId: documentVersions.documentId, versionId: documentVersions.id })
    .from(documentVersions)
    .where(isAmong(documentVersions.documentId, receipts.map(({ documentId }) => documentId)))
    .orderBy(asc(documentVersions.documentId), desc(documentVersions.version));
  const versionOf = new Map(lastVersions.map(({ documentId, versionId }) => [documentId, versionId]));
  const lines = await readLines(database, [...versionOf.values()]);
  return receipts.map(({ happenedAt, ...facts }) => ({
    ...facts,
    happenedAt: happenedAt.toISOString(),
    lines: (lines.get(versionOf.get(facts.documentId) ?? '') ?? []).map(({ name, unit, quantity, price }) => ({
      name,
      unit,
      quantity: decimal(quantity).toString(),
      price: decimal(price).toString(),
    })),
  }));
}

export function createOrderReader({ inSnapshot }: Pick<Database, 'inSnapshot'>): OrderReader {
  return {
    readOrders: (scope) => inSnapshot((database) => readOrdersWhere(database, scope, isShownInList(database, scope))),
    readOrder: async (id, scope) => (await inSnapshot((database) => readOrdersWhere(database, scope, eq(purchaseOrders.id, id))))[0],
    readOffAgreementReceipts: (scope) => inSnapshot((database) => readOffAgreement(database, scope)),
  };
}
