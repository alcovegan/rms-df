import { type Decimal, decimal, type Scope, sumOf } from '@rms/domain';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';

import { mayUseWarehouse, venueInScope } from '../access/scope.ts';
import { type Database, readClock } from '../database/database.ts';
import { documentLines, documents, documentVersions, type FoundDifference, stockBalances, stockCountDifferences, stockItems, users, warehouses } from '../database/schema.ts';
import type { NamedItem } from './balances.ts';
import { nameItems, readItems, readLastVersion } from './document-versions.ts';
import { IS_IN_FORCE } from './warehouse-ledger.ts';

/** An item to be counted. Nothing in it tells what the books say, not even that they say something strange. */
export interface SheetItem extends Omit<NamedItem, 'id'> {
  readonly stockItemId: string;
}

export interface ShownCountLine extends SheetItem, FoundDifference {
  readonly lineNumber: number;
  readonly counted: string;
  /** What the author was told. The other figures are those of now: something from before the count may have come since. */
  readonly atRecording: FoundDifference;
}

export interface ShownCount {
  readonly id: string;
  readonly warehouseId: string;
  readonly warehouseName: string;
  /** Null for a warehouse of the whole group. The reader always tells it. */
  readonly venueId?: string | null;
  /** ISO 8601 in UTC. */
  readonly happenedAt: string;
  readonly userName: string;
  readonly lines: readonly ShownCountLine[];
  /** Neither is below zero, and nobody sets one off against the other. */
  readonly shortageCost: string;
  readonly surplusCost: string;
}

/** Both are ISO 8601 in UTC, and one of them is always there. */
export interface CountedItem {
  readonly stockItemId: string;
  readonly openedAt: string | null;
  /** The count that happened last, whenever it was recorded. */
  readonly lastCountedAt: string | null;
}

export interface CountedItems {
  /** The clock of the database, ISO 8601 in UTC. */
  readonly now: string;
  readonly items: CountedItem[];
}

export interface CountReader {
  /** Every item that a document has touched in the warehouse, by name. Undefined if there is no such warehouse in the scope. */
  readonly readCountSheet: (warehouseId: string, scope: Scope) => Promise<SheetItem[] | undefined>;
  /** When every item with an opening balance or a count was opened and counted last. Undefined if there is no such warehouse in the scope. */
  readonly readCountedItems: (warehouseId: string, scope: Scope) => Promise<CountedItems | undefined>;
  /** Undefined if there is no such count in the scope. */
  readonly readCount: (id: string, scope: Scope) => Promise<ShownCount | undefined>;
}

function describeItem({ id, name, unit, kind }: NamedItem): SheetItem {
  return { stockItemId: id, name, unit, kind };
}

/** Of what is above zero. */
function sumAbove(amounts: readonly Decimal[]): string {
  return sumOf(amounts.filter((amount) => amount.isMoreThan('0'))).toString();
}

export function createCountReader({ api, inSnapshot }: Pick<Database, 'api' | 'inSnapshot'>): CountReader {
  return {
    async readCountSheet(warehouseId, scope) {
      const [[warehouse], items] = await Promise.all([
        api.select({ id: warehouses.id }).from(warehouses).where(and(eq(warehouses.id, warehouseId), venueInScope(warehouses.venueId, scope))),
        // There is a balance for exactly what a document has touched. It is not even read what it is.
        api
          .select({ id: stockItems.id, name: stockItems.name, unit: stockItems.unit, kind: stockItems.kind })
          .from(stockBalances)
          .innerJoin(stockItems, eq(stockItems.id, stockBalances.stockItemId))
          .where(eq(stockBalances.warehouseId, warehouseId))
          .orderBy(asc(stockItems.name), asc(stockItems.id)),
      ]);
      return warehouse && items.map(describeItem);
    },

    readCountedItems: (warehouseId, scope) =>
      inSnapshot(async (transaction) => {
        const [warehouse] = await transaction.select({ id: warehouses.id }).from(warehouses).where(and(eq(warehouses.id, warehouseId), venueInScope(warehouses.venueId, scope)));
        if (!warehouse) return undefined;
        const lastOf = (kind: 'stocktake' | 'stock_count') =>
          sql<Date | null>`max(${documentVersions.happenedAt}) filter (where ${documents.kind} = ${kind})`.mapWith(documentVersions.happenedAt);
        const rows = await transaction
          .select({ stockItemId: documentLines.stockItemId, openedAt: lastOf('stocktake'), lastCountedAt: lastOf('stock_count') })
          .from(documentLines)
          .innerJoin(documentVersions, eq(documentVersions.id, documentLines.documentVersionId))
          .innerJoin(documents, eq(documents.id, documentVersions.documentId))
          .where(and(eq(documentVersions.warehouseId, warehouseId), inArray(documents.kind, ['stocktake', 'stock_count']), IS_IN_FORCE))
          .groupBy(documentLines.stockItemId);
        const items = rows.map(({ stockItemId, openedAt, lastCountedAt }) => ({ stockItemId, openedAt: openedAt?.toISOString() ?? null, lastCountedAt: lastCountedAt?.toISOString() ?? null }));
        return { now: await readClock(transaction), items };
      }),

    readCount: (id, scope) =>
      inSnapshot(async (transaction) => {
        const count = await readLastVersion(transaction, id);
        if (count?.kind !== 'stock_count' || !(await mayUseWarehouse(transaction, count.warehouseId, scope))) return undefined;
        const [author] = await transaction.select({ name: users.name }).from(users).where(eq(users.id, count.authorId));
        const [warehouse] = await transaction.select({ name: warehouses.name, venueId: warehouses.venueId }).from(warehouses).where(eq(warehouses.id, count.warehouseId));
        if (!author || !warehouse) throw new Error(`The count ${id} has lost its author or its warehouse`);
        const itemOf = nameItems(await readItems(transaction, count.lines.map(({ stockItemId }) => stockItemId)));
        const rows = await transaction.select().from(stockCountDifferences).where(eq(stockCountDifferences.documentId, id));
        const now = new Map(rows.map((row) => [row.lineNumber, row]));
        const atRecording = new Map(count.answeredStock.map(({ stockItemId, found }) => [stockItemId, found]));

        const lines = count.lines.map(({ lineNumber, stockItemId, quantity }): ShownCountLine => {
          const [current, first] = [now.get(lineNumber), atRecording.get(stockItemId)];
          if (!current || !first) throw new Error(`The count ${id} has no difference in line ${lineNumber}, pnpm stock:recalculate makes it again`);
          const { bookQuantity, quantityDifference, costDifference } = current;
          return { lineNumber, ...describeItem(itemOf(stockItemId)), counted: quantity.toString(), bookQuantity, quantityDifference, costDifference, atRecording: first };
        });
        const costs = lines.map(({ costDifference }) => decimal(costDifference));
        return {
          id,
          warehouseId: count.warehouseId,
          warehouseName: warehouse.name,
          venueId: warehouse.venueId,
          happenedAt: count.happenedAt.toISOString(),
          userName: author.name,
          lines,
          shortageCost: sumAbove(costs.map((cost) => decimal('0').minus(cost))),
          surplusCost: sumAbove(costs),
        };
      }),
  };
}
