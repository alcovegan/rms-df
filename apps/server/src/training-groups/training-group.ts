import { getTableName, sql } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Client } from 'pg';

import * as tables from '../database/schema.ts';

const CONNECT_TIMEOUT_MS = 5_000;
const QUERY_TIMEOUT_MS = 10_000;
/** Any number of our own: two commands started at once then take turns. */
const LOCK_ID = 20_261_224;

/** Everything one training group consists of. */
export interface TrainingGroup {
  readonly legalEntities: readonly (typeof tables.legalEntities.$inferInsert)[];
  /** The umbrella brand goes before its members. */
  readonly brands: readonly (typeof tables.brands.$inferInsert)[];
  readonly venues: readonly (typeof tables.venues.$inferInsert)[];
  readonly venueBrands: readonly (typeof tables.venueBrands.$inferInsert)[];
  readonly warehouses: readonly (typeof tables.warehouses.$inferInsert)[];
}

export type FillResult = 'filled' | 'not-migrated' | 'not-empty';

type Transaction = Parameters<Parameters<NodePgDatabase['transaction']>[0]>[0];

/**
 * What makes a group. Shifts do not count: RMS asks the till as soon as it starts, before anybody can create a group.
 * Everything else that a person writes down needs a venue or a legal entity first.
 */
const STRUCTURE = [tables.legalEntities, tables.brands, tables.venues, tables.venueBrands, tables.warehouses];

async function isMigrated(transaction: Transaction): Promise<boolean> {
  const { rows } = await transaction.execute<{ name: string }>(
    sql`select tablename as name from pg_tables where schemaname = ${tables.rms.schemaName}`,
  );
  const names = new Set(rows.map(({ name }) => name));
  return STRUCTURE.every((table) => names.has(getTableName(table)));
}

/** Creates the group in a database without one. If there is any structure already, changes nothing: it may be somebody's work. */
export async function fillWithTrainingGroup(databaseUrl: string, group: TrainingGroup): Promise<FillResult> {
  const client = new Client({
    connectionString: databaseUrl,
    connectionTimeoutMillis: CONNECT_TIMEOUT_MS,
    query_timeout: QUERY_TIMEOUT_MS,
  });
  await client.connect();
  try {
    return await drizzle(client, { casing: 'snake_case' }).transaction(async (transaction): Promise<FillResult> => {
      await transaction.execute(sql`select pg_advisory_xact_lock(${LOCK_ID})`);
      if (!(await isMigrated(transaction))) return 'not-migrated';
      for (const table of STRUCTURE) {
        if ((await transaction.$count(table)) > 0) return 'not-empty';
      }
      await transaction.insert(tables.legalEntities).values([...group.legalEntities]);
      await transaction.insert(tables.brands).values([...group.brands]);
      await transaction.insert(tables.venues).values([...group.venues]);
      await transaction.insert(tables.venueBrands).values([...group.venueBrands]);
      await transaction.insert(tables.warehouses).values([...group.warehouses]);
      return 'filled';
    });
  } finally {
    await client.end();
  }
}
