import { type Decimal, decimal, sumOf } from '@rms/domain';
import { asc, eq } from 'drizzle-orm';

import type { Database } from '../database/database.ts';
import { type FoundDifference, stockBalances, stockCountDifferences, stockItems, users, warehouses } from '../database/schema.ts';
import type { NamedItem } from './balances.ts';
import { nameItems, readItems, readLastVersion } from './document-versions.ts';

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
  /** ISO 8601 in UTC. */
  readonly happenedAt: string;
  readonly userName: string;
  readonly lines: readonly ShownCountLine[];
  /** Neither is below zero, and nobody sets one off against the other. */
  readonly shortageCost: string;
  readonly surplusCost: string;
}

export interface CountReader {
  /** Every item that a document has touched in the warehouse, by name. Undefined if there is no such warehouse. */
  readonly readCountSheet: (warehouseId: string) => Promise<SheetItem[] | undefined>;
  /** Undefined if there is no such count. */
  readonly readCount: (id: string) => Promise<ShownCount | undefined>;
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
    async readCountSheet(warehouseId) {
      const [[warehouse], items] = await Promise.all([
        api.select({ id: warehouses.id }).from(warehouses).where(eq(warehouses.id, warehouseId)),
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

    readCount: (id) =>
      inSnapshot(async (transaction) => {
        const count = await readLastVersion(transaction, id);
        if (count?.kind !== 'stock_count') return undefined;
        const [author] = await transaction.select({ name: users.name }).from(users).where(eq(users.id, count.authorId));
        const [warehouse] = await transaction.select({ name: warehouses.name }).from(warehouses).where(eq(warehouses.id, count.warehouseId));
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
          happenedAt: count.happenedAt.toISOString(),
          userName: author.name,
          lines,
          shortageCost: sumAbove(costs.map((cost) => decimal('0').minus(cost))),
          surplusCost: sumAbove(costs),
        };
      }),
  };
}
