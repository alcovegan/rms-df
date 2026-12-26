import type { Decimal } from '@rms/domain';
import { sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';

import {
  type AnsweredBalance,
  type AuditedDocument,
  auditLog,
  cookings,
  type DocumentAction,
  documentLines,
  documentVersions,
  warehouses,
} from '../database/schema.ts';
import type { Purchase } from './document-content.ts';
import { lockShiftCosts, sumUpShifts } from './costed-sales.ts';
import { type CalculatedWarehouse, writeWarehouse } from './warehouse-writer.ts';

/** The clock of the author may be a little fast. */
const MOST_MINUTES_AHEAD = 5;

/** Of the two only the database knows the time. The name is null if there is no such warehouse. */
export async function readWarehouse(transaction: NodePgDatabase, id: string, happenedAt: Date) {
  const { rows } = await transaction.execute<{ isTooLate: boolean; warehouseName: string | null }>(sql`
    select ${happenedAt.toISOString()}::timestamptz > clock_timestamp() + make_interval(mins => ${MOST_MINUTES_AHEAD}) as "isTooLate",
      (select ${warehouses.name} from ${warehouses} where ${warehouses.id} = ${id}) as "warehouseName"`);
  const [row] = rows;
  if (!row) throw new Error('The database has not told its time');
  return row;
}

export interface VersionToWrite {
  readonly documentId: string;
  readonly version: number;
  readonly warehouseId: string;
  readonly happenedAt: Date;
  readonly authorId: string;
  /** Only of a correction. The database makes the others. */
  readonly id?: string;
  readonly answeredStock: readonly AnsweredBalance[];
  /** Only of a receipt whose author was asked about an order. */
  readonly purchase?: Purchase | undefined;
  /** In the order of their numbers. A cooking and a count have no prices. */
  readonly lines: readonly { readonly stockItemId: string; readonly quantity: Decimal; readonly price?: Decimal }[];
  readonly cooking?: {
    readonly preparationId: string;
    readonly quantity: Decimal;
    readonly recipeId: string;
    readonly answeredCost: Decimal;
  };
}

async function writeVersion(transaction: NodePgDatabase, { lines, cooking, purchase, ...content }: VersionToWrite): Promise<void> {
  const ofPurchase = purchase && { purchaseOrderId: purchase.orderId, isOffAgreement: purchase.orderId === null };
  const [version] = await transaction.insert(documentVersions).values({ ...content, ...ofPurchase }).returning({ id: documentVersions.id });
  if (!version) throw new Error('The database has not returned the new version');
  const documentVersionId = version.id;
  await transaction.insert(documentLines).values(
    lines.map(({ stockItemId, quantity, price }, index) => ({
      documentVersionId,
      lineNumber: index + 1,
      stockItemId,
      quantity: quantity.toString(),
      price: price?.toString() ?? null,
    })),
  );
  if (!cooking) return;
  const { quantity, answeredCost, ...about } = cooking;
  await transaction
    .insert(cookings)
    .values({ documentVersionId, ...about, quantity: quantity.toString(), answeredCost: answeredCost.toString() });
}

export interface WarehouseChange {
  readonly version: VersionToWrite;
  /** What has become of the warehouse with it: a document may change what was made and sold after it. */
  readonly warehouse: Omit<CalculatedWarehouse, 'added'>;
  readonly action: DocumentAction;
  readonly audited: Omit<AuditedDocument, 'happenedAt'>;
}

/** Everything that a new version of a document leaves behind: itself, what follows from it, and an entry of the audit log. */
export async function writeChange(
  transaction: NodePgDatabase,
  { version, warehouse, action, audited }: WarehouseChange,
): Promise<void> {
  await writeVersion(transaction, version);
  const added = { happenedAt: version.happenedAt, versions: 1 };
  const shiftIds = [...(await writeWarehouse(transaction, version.warehouseId, { ...warehouse, added }))];
  await lockShiftCosts(transaction, shiftIds);
  await sumUpShifts(transaction, shiftIds);
  await transaction.insert(auditLog).values({
    userId: version.authorId,
    action,
    documentId: version.documentId,
    content: { ...audited, happenedAt: version.happenedAt.toISOString() },
  });
}
