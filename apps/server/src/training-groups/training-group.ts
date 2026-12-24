import { getTableName, sql } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Client } from 'pg';

import * as tables from '../database/schema.ts';
import { findMissingPart, isEmpty, type MissingPart, type TrainingGroup } from './group-content.ts';

const CONNECT_TIMEOUT_MS = 5_000;
const QUERY_TIMEOUT_MS = 10_000;
/** Any number of our own: two commands started at once then take turns. */
const LOCK_ID = 20_261_224;

export type FillResult =
  | { readonly state: 'filled' }
  /** The group was there, but from an earlier version of RMS. */
  | { readonly state: 'completed'; readonly added: MissingPart }
  | { readonly state: 'not-migrated' }
  | { readonly state: 'not-empty' };

const TABLES = [
  tables.legalEntities,
  tables.brands,
  tables.venues,
  tables.venueBrands,
  tables.warehouses,
  tables.users,
  tables.stockItems,
];

type Transaction = Parameters<Parameters<NodePgDatabase['transaction']>[0]>[0];

async function isMigrated(transaction: Transaction): Promise<boolean> {
  const { rows } = await transaction.execute<{ name: string }>(
    sql`select tablename as name from pg_tables where schemaname = ${tables.rms.schemaName}`,
  );
  const names = new Set(rows.map(({ name }) => name));
  return TABLES.every((table) => names.has(getTableName(table)));
}

/**
 * What makes a group. Shifts do not count: RMS asks the till as soon as it starts, before anybody can create a group.
 * Everything else that a person writes down needs one of these first.
 */
async function readGroup(transaction: Transaction): Promise<TrainingGroup> {
  return {
    legalEntities: await transaction.select().from(tables.legalEntities),
    brands: await transaction.select().from(tables.brands),
    venues: await transaction.select().from(tables.venues),
    venueBrands: await transaction.select().from(tables.venueBrands),
    warehouses: await transaction.select().from(tables.warehouses),
    users: await transaction.select().from(tables.users),
    stockItems: await transaction.select().from(tables.stockItems),
  };
}

async function writePeopleAndGoods(transaction: Transaction, { users, stockItems }: MissingPart): Promise<void> {
  if (users.length > 0) await transaction.insert(tables.users).values([...users]);
  if (stockItems.length > 0) await transaction.insert(tables.stockItems).values([...stockItems]);
}

/**
 * Creates the group in a database without one, and adds what it has got since to the same group from an earlier version.
 * Any other structure is left alone: it may be somebody's work.
 */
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
      if (!(await isMigrated(transaction))) return { state: 'not-migrated' };
      const stored = await readGroup(transaction);
      if (!isEmpty(stored)) {
        const missing = findMissingPart(stored, group);
        if (!missing) return { state: 'not-empty' };
        await writePeopleAndGoods(transaction, missing);
        return { state: 'completed', added: missing };
      }
      await transaction.insert(tables.legalEntities).values([...group.legalEntities]);
      await transaction.insert(tables.brands).values([...group.brands]);
      await transaction.insert(tables.venues).values([...group.venues]);
      await transaction.insert(tables.venueBrands).values([...group.venueBrands]);
      await transaction.insert(tables.warehouses).values([...group.warehouses]);
      await writePeopleAndGoods(transaction, group);
      return { state: 'filled' };
    });
  } finally {
    await client.end();
  }
}
