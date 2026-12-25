import type { Decimal, StockBalance, WarehouseState } from '@rms/domain';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';

import {
  type AnsweredBalance,
  type AuditedDocument,
  auditLog,
  cookings,
  type DocumentAction,
  documentLines,
  documentVersions,
  stockBalances,
  type StoredBalance,
  warehouses,
} from '../database/schema.ts';
import { findChanges } from './balances.ts';
import { type KeptState, replaceStates } from './warehouse-states.ts';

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

export function readBalances(transaction: NodePgDatabase, warehouseId: string): Promise<StoredBalance[]> {
  const { stockItemId, quantity, cost } = stockBalances;
  return transaction.select({ stockItemId, quantity, cost }).from(stockBalances).where(eq(stockBalances.warehouseId, warehouseId));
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
  /** In the order of their numbers. A cooking has no prices. */
  readonly lines: readonly { readonly stockItemId: string; readonly quantity: Decimal; readonly price?: Decimal }[];
  readonly cooking?: {
    readonly preparationId: string;
    readonly quantity: Decimal;
    readonly recipeId: string;
    readonly answeredCost: Decimal;
  };
}

async function writeVersion(transaction: NodePgDatabase, { lines, cooking, ...content }: VersionToWrite): Promise<void> {
  const [version] = await transaction.insert(documentVersions).values(content).returning({ id: documentVersions.id });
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

async function writeBalances(
  transaction: NodePgDatabase,
  warehouseId: string,
  stored: readonly StoredBalance[],
  calculated: ReadonlyMap<string, StockBalance>,
): Promise<void> {
  const { changed, gone } = findChanges(stored, calculated);
  if (gone.length > 0) {
    await transaction
      .delete(stockBalances)
      .where(and(eq(stockBalances.warehouseId, warehouseId), inArray(stockBalances.stockItemId, [...gone])));
  }
  if (changed.length === 0) return;
  await transaction
    .insert(stockBalances)
    .values(changed.map((balance) => ({ warehouseId, ...balance })))
    .onConflictDoUpdate({
      target: [stockBalances.warehouseId, stockBalances.stockItemId],
      set: { quantity: sql`excluded.quantity`, cost: sql`excluded.cost` },
    });
}

export interface WarehouseChange {
  readonly version: VersionToWrite;
  /** All balances of the warehouse, before and after: a document may change what was made after it. */
  readonly stored: readonly StoredBalance[];
  readonly calculated: ReadonlyMap<string, StockBalance>;
  /** Where the calculation began, and the states that it has left behind on its way from there. */
  readonly start: KeptState | undefined;
  readonly states: readonly WarehouseState[];
  readonly action: DocumentAction;
  readonly audited: Omit<AuditedDocument, 'happenedAt'>;
}

/** Everything that a new version of a document leaves behind: itself, balances, kept states and an entry of the audit log. */
export async function writeChange(
  transaction: NodePgDatabase,
  { version, stored, calculated, start, states, action, audited }: WarehouseChange,
): Promise<void> {
  await writeVersion(transaction, version);
  await writeBalances(transaction, version.warehouseId, stored, calculated);
  await replaceStates(transaction, version.warehouseId, start, states);
  await transaction.insert(auditLog).values({
    userId: version.authorId,
    action,
    documentId: version.documentId,
    content: { ...audited, happenedAt: version.happenedAt.toISOString() },
  });
}
