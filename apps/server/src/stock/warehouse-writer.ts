import type { StockBalance, WarehouseCalculation } from '@rms/domain';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';

import { stockBalances, type StoredBalance } from '../database/schema.ts';
import { findChanges } from './balances.ts';
import { writeSaleCosts } from './costed-sales.ts';
import { writeCountDifferences } from './count-differences.ts';
import type { CountedRow } from './warehouse-ledger.ts';
import { replaceStates, type WarehouseHistory } from './warehouse-states.ts';

/** One statement of PostgreSQL takes 65 535 values, a balance has seven of them. */
const BALANCES_PER_INSERT = 5_000;

export function readBalances(transaction: NodePgDatabase, warehouseId: string): Promise<StoredBalance[]> {
  const { warehouseId: owner, ...balance } = stockBalances;
  const { stockItemId, quantity, cost, lastQuantity, lastCost, priceOfNothing } = balance;
  return transaction
    .select({ stockItemId, quantity, cost, lastQuantity, lastCost, priceOfNothing })
    .from(stockBalances)
    .where(eq(owner, warehouseId));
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
  for (let start = 0; start < changed.length; start += BALANCES_PER_INSERT) {
    await transaction
      .insert(stockBalances)
      .values(changed.slice(start, start + BALANCES_PER_INSERT).map((balance) => ({ warehouseId, ...balance })))
      .onConflictDoUpdate({
        target: [stockBalances.warehouseId, stockBalances.stockItemId],
        set: {
          quantity: sql`excluded.quantity`,
          cost: sql`excluded.cost`,
          lastQuantity: sql`excluded.last_quantity`,
          lastCost: sql`excluded.last_cost`,
          priceOfNothing: sql`excluded.price_of_nothing`,
        },
      });
  }
}

export interface CalculatedWarehouse {
  /** What was calculated from, together with where it began. */
  readonly history: Pick<WarehouseHistory, 'start' | 'sales' | 'counts' | 'counted'>;
  /** A document that is in the calculation, but was not in the database yet when the history was read. */
  readonly added?: CountedRow;
  /** All balances of the warehouse as they are in the database. */
  readonly stored: readonly StoredBalance[];
  readonly balances: ReadonlyMap<string, StockBalance>;
  readonly states: WarehouseCalculation['states'];
  readonly sales: WarehouseCalculation['sales'];
  readonly counts: WarehouseCalculation['counts'];
}

/**
 * Everything that follows from a change in the warehouse: balances, costs of what was sold since, what the counts since have
 * found, and kept states. Returns the shifts whose sums have to be made again.
 */
export async function writeWarehouse(
  transaction: NodePgDatabase,
  warehouseId: string,
  { history, added, stored, balances, states, sales, counts }: CalculatedWarehouse,
): Promise<ReadonlySet<string>> {
  await writeBalances(transaction, warehouseId, stored, balances);
  const shiftIds = await writeSaleCosts(transaction, history.sales, sales);
  await writeCountDifferences(transaction, history.counts, counts);
  await replaceStates(transaction, warehouseId, { start: history.start, counted: added ? [...history.counted, added] : history.counted }, states);
  return shiftIds;
}
