import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Client } from 'pg';

import { costedSales, documentVersions, pointsOfSale, stockBalances, stockStates } from '../database/schema.ts';
import { costPlace, findPlaces, readShiftSums } from './costing.ts';
import type { Place } from './write-off.ts';

const CONNECT_TIMEOUT_MS = 5_000;
/** Enough for years of documents of one warehouse, and for the documents that are being recorded there. */
const QUERY_TIMEOUT_MS = 60_000;
/** A shift that changes its warehouse meanwhile takes two. More only come if the till is faster than we are. */
const MOST_ROUNDS = 10;

export interface RecalculationReport {
  /** How many balances there are now. */
  readonly balances: number;
  /** How many of them were wrong, were missing or should not have been there. */
  readonly differed: number;
  /** The same for the costs of the shifts. */
  readonly shifts: number;
  readonly shiftsDiffered: number;
}

/** Every warehouse in which anything is calculated or could be, and the place of the sales without one. */
async function findAllPlaces(database: NodePgDatabase): Promise<Place[]> {
  const warehouses = await database
    .select({ id: documentVersions.warehouseId })
    .from(documentVersions)
    .union(database.select({ id: stockBalances.warehouseId }).from(stockBalances))
    .union(database.select({ id: stockStates.warehouseId }).from(stockStates))
    .union(database.select({ id: pointsOfSale.warehouseId }).from(pointsOfSale));
  const sold = await database.selectDistinct({ id: costedSales.warehouseId }).from(costedSales);
  return [...new Set([...warehouses, ...sold].map(({ id }) => id)).add(null)];
}

function countDifferent(before: ReadonlyMap<string, string>, after: ReadonlyMap<string, string>): number {
  const ids = new Set([...before.keys(), ...after.keys()]);
  return [...ids].filter((id) => before.get(id) !== after.get(id)).length;
}

/**
 * Throws everything calculated away and makes it from the documents and the shifts again: balances, kept states, what the
 * counts have found and costs of what was sold. Warehouse by warehouse: goods are received and sold meanwhile, and if the
 * work is interrupted, every warehouse is still either the earlier or the new one.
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
    const before = await readShiftSums(database);
    const total = { balances: 0, differed: 0 };
    const cost = async (place: Place, isEverything: boolean): Promise<void> => {
      // A state that is of no use is replaced here, so nobody has to hear of it.
      const report = await database.transaction((transaction) => costPlace(transaction, place, { isEverything, onUselessState: () => {} }));
      if (!isEverything) return;
      total.balances += report.balances;
      total.differed += report.differed;
    };
    for (const place of await findAllPlaces(database)) await cost(place, true);
    for (let round = 0; round < MOST_ROUNDS; round += 1) {
      const places = await findPlaces(database);
      if (places.length === 0) break;
      for (const place of places) await cost(place, false);
    }
    const after = await readShiftSums(database);
    return { ...total, shifts: after.size, shiftsDiffered: countDifferent(before, after) };
  } finally {
    await client.end();
  }
}
