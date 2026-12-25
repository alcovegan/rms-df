import { calculateWarehouse } from '@rms/domain';
import { eq } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Client } from 'pg';

import { documentVersions, stockBalances, stockStates } from '../database/schema.ts';
import { waitForWarehouse } from '../database/turns.ts';
import { countDifferences, toStoredBalances } from './balances.ts';
import { readEntries } from './warehouse-ledger.ts';
import { replaceStates } from './warehouse-states.ts';

const CONNECT_TIMEOUT_MS = 5_000;
/** Enough for years of documents of one warehouse, and for the documents that are being recorded there. */
const QUERY_TIMEOUT_MS = 60_000;
/** One statement of PostgreSQL takes 65 535 values, a balance has four of them. */
const BALANCES_PER_INSERT = 10_000;

export interface RecalculationReport {
  /** How many balances there are now. */
  readonly balances: number;
  /** How many of them were wrong, were missing or should not have been there. */
  readonly differed: number;
}

async function recalculateWarehouse(transaction: NodePgDatabase, warehouseId: string): Promise<RecalculationReport> {
  await waitForWarehouse(transaction, warehouseId);
  const isOfWarehouse = eq(stockBalances.warehouseId, warehouseId);
  const stored = await transaction.select().from(stockBalances).where(isOfWarehouse);
  const { balances: calculated, states } = calculateWarehouse(await readEntries(transaction, warehouseId));

  await transaction.delete(stockBalances).where(isOfWarehouse);
  const rows = toStoredBalances(calculated).map((balance) => ({ warehouseId, ...balance }));
  for (let start = 0; start < rows.length; start += BALANCES_PER_INSERT) {
    await transaction.insert(stockBalances).values(rows.slice(start, start + BALANCES_PER_INSERT));
  }
  await replaceStates(transaction, warehouseId, undefined, states);
  return { balances: rows.length, differed: countDifferences(stored, calculated) };
}

/**
 * Throws all balances and kept states away and calculates them from the documents again. Warehouse by warehouse: goods
 * are received meanwhile, and if the work is interrupted, every balance is still either the earlier or the new one.
 */
export async function recalculateStock(databaseUrl: string): Promise<RecalculationReport> {
  const client = new Client({
    connectionString: databaseUrl,
    connectionTimeoutMillis: CONNECT_TIMEOUT_MS,
    query_timeout: QUERY_TIMEOUT_MS,
  });
  await client.connect();
  try {
    const database = drizzle(client, { casing: 'snake_case' });
    // A warehouse that gets its first document later has right balances from the start.
    const warehouses = await database
      .select({ id: documentVersions.warehouseId })
      .from(documentVersions)
      .union(database.select({ id: stockBalances.warehouseId }).from(stockBalances))
      .union(database.select({ id: stockStates.warehouseId }).from(stockStates));
    const total = { balances: 0, differed: 0 };
    for (const { id } of warehouses) {
      const { balances, differed } = await database.transaction((transaction) => recalculateWarehouse(transaction, id));
      total.balances += balances;
      total.differed += differed;
    }
    return total;
  } finally {
    await client.end();
  }
}
