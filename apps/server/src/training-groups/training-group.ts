import { sql } from 'drizzle-orm';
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
  readonly warehouseLegalEntities: readonly (typeof tables.warehouseLegalEntities.$inferInsert)[];
}

export type FillResult = 'filled' | 'not-migrated' | 'not-empty';

type Transaction = Parameters<Parameters<NodePgDatabase['transaction']>[0]>[0];

/** Asks the database for its tables, so a table that appears later cannot be forgotten here. */
async function findProductTables(transaction: Transaction): Promise<string[]> {
  const { rows } = await transaction.execute<{ name: string }>(
    sql`select tablename as name from pg_tables where schemaname = ${tables.rms.schemaName}`,
  );
  return rows.map(({ name }) => name);
}

async function hasRows(transaction: Transaction, table: string): Promise<boolean> {
  const name = sql`${sql.identifier(tables.rms.schemaName)}.${sql.identifier(table)}`;
  const { rows } = await transaction.execute(sql`select 1 from ${name} limit 1`);
  return rows.length > 0;
}

/** Fills an empty database. If there is anything in it already, changes nothing: the data may be somebody's work. */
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
      const names = await findProductTables(transaction);
      if (names.length === 0) return 'not-migrated';
      for (const name of names) {
        if (await hasRows(transaction, name)) return 'not-empty';
      }
      await transaction.insert(tables.legalEntities).values([...group.legalEntities]);
      await transaction.insert(tables.brands).values([...group.brands]);
      await transaction.insert(tables.venues).values([...group.venues]);
      await transaction.insert(tables.venueBrands).values([...group.venueBrands]);
      await transaction.insert(tables.warehouses).values([...group.warehouses]);
      await transaction.insert(tables.warehouseLegalEntities).values([...group.warehouseLegalEntities]);
      return 'filled';
    });
  } finally {
    await client.end();
  }
}
