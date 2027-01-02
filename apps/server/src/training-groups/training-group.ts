import { formatPhone } from '@rms/domain';
import { eq, getTableName, isNotNull, isNull, sql } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Client } from 'pg';

import * as tables from '../database/schema.ts';
import { waitForPeople } from '../database/turns.ts';
import { findMissingPart, isEmpty, isStructureOf, isWithoutGroup, type MissingPart, type StoredGroup, type TrainingGroup } from './group-content.ts';
import { completeAccess, findTakenPhone, readAccess } from './training-access.ts';
import { completeRoles } from './training-roles.ts';

const CONNECT_TIMEOUT_MS = 5_000;
const QUERY_TIMEOUT_MS = 10_000;
/** Any number of our own: two commands started at once then take turns. */
const LOCK_ID = 20_261_224;

export type FillResult =
  /** `hadPeople`: somebody was there already, and they have stayed as they were. */
  | { readonly state: 'filled'; readonly hadPeople: boolean }
  /** The group was there, but from an earlier version of RMS. */
  | { readonly state: 'completed'; readonly added: MissingPart; readonly accessCount: number; readonly roleCount: number }
  | { readonly state: 'not-migrated' }
  | { readonly state: 'not-empty' }
  /** Somebody who was there has a number of the group. */
  | { readonly state: 'phone-taken'; readonly phone: string; readonly by: string };

const TABLES = [
  tables.cities,
  tables.legalEntities,
  tables.brands,
  tables.venues,
  tables.venueBrands,
  tables.warehouses,
  tables.users,
  tables.userAccess,
  tables.userPasswords,
  tables.userRoles,
  tables.stockItems,
  tables.recipes,
  tables.recipeIngredients,
  tables.dishes,
  tables.dishPrices,
  tables.pointsOfSale,
  tables.dishMatches,
  tables.suppliers,
  tables.agreedPrices,
];

const NOTHING: MissingPart = { users: [], stockItems: [] };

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
async function readGroup(transaction: Transaction): Promise<StoredGroup> {
  const { id, name, address } = tables.venues;
  return {
    cities: await transaction.select().from(tables.cities),
    legalEntities: await transaction.select().from(tables.legalEntities),
    brands: await transaction.select().from(tables.brands),
    venues: await transaction
      .select({ id, name, city: tables.cities.name, address })
      .from(tables.venues)
      .innerJoin(tables.cities, eq(tables.cities.id, tables.venues.cityId)),
    venueBrands: await transaction.select().from(tables.venueBrands),
    warehouses: await transaction.select().from(tables.warehouses),
    users: await transaction.select().from(tables.users),
    stockItems: await transaction.select().from(tables.stockItems),
    recipes: await transaction.select({ id: tables.recipes.id }).from(tables.recipes).where(isNull(tables.recipes.dishId)),
    dishRecipes: await transaction.select({ id: tables.recipes.id }).from(tables.recipes).where(isNotNull(tables.recipes.dishId)),
    dishes: await transaction.select().from(tables.dishes),
    dishPrices: await transaction.select().from(tables.dishPrices),
    pointsOfSale: await transaction.select().from(tables.pointsOfSale),
    dishMatches: await transaction.select().from(tables.dishMatches),
    suppliers: await transaction.select().from(tables.suppliers),
    agreedPrices: await transaction.select({ id: tables.agreedPrices.id }).from(tables.agreedPrices),
  };
}

async function writeStructure(transaction: Transaction, { cities = [], legalEntities, brands, venues, venueBrands, warehouses }: TrainingGroup): Promise<void> {
  const cityIds = new Map(cities.map(({ id, name }) => [name, id]));
  const cityIdOf = (name: string): string => {
    const id = cityIds.get(name);
    if (id === undefined) throw new Error(`The group has no city ${name}`);
    return id;
  };
  await transaction.insert(tables.cities).values([...cities]);
  await transaction.insert(tables.legalEntities).values([...legalEntities]);
  await transaction.insert(tables.brands).values([...brands]);
  await transaction.insert(tables.venues).values(venues.map(({ city, ...venue }) => ({ ...venue, cityId: cityIdOf(city) })));
  await transaction.insert(tables.venueBrands).values([...venueBrands]);
  await transaction.insert(tables.warehouses).values([...warehouses]);
}

/** Everything besides the structure. Nothing of it gets into the audit log: nobody has done it in RMS. */
async function writeContent(transaction: Transaction, content: MissingPart): Promise<void> {
  const { users, stockItems, recipes = [], dishes = [], dishPrices = [], dishRecipes = [], pointsOfSale = [], dishMatches = [] } = content;
  const { suppliers = [], agreedPrices = [] } = content;
  if (users.length > 0) await transaction.insert(tables.users).values([...users]);
  if (stockItems.length > 0) await transaction.insert(tables.stockItems).values([...stockItems]);
  if (dishes.length > 0) await transaction.insert(tables.dishes).values([...dishes]);
  if (dishPrices.length > 0) await transaction.insert(tables.dishPrices).values([...dishPrices]);
  if (pointsOfSale.length > 0) await transaction.insert(tables.pointsOfSale).values([...pointsOfSale]);
  if (dishMatches.length > 0) await transaction.insert(tables.dishMatches).values([...dishMatches]);
  if (suppliers.length > 0) await transaction.insert(tables.suppliers).values([...suppliers]);
  if (agreedPrices.length > 0) await transaction.insert(tables.agreedPrices).values([...agreedPrices]);
  for (const { ingredients, ...recipe } of [...recipes, ...dishRecipes]) {
    await transaction.insert(tables.recipes).values(recipe);
    await transaction
      .insert(tables.recipeIngredients)
      .values(ingredients.map((ingredient, index) => ({ ...ingredient, recipeId: recipe.id, lineNumber: index + 1 })));
  }
}

/**
 * Creates the group in a database without one, whoever is there already, and adds what it has got since to the same group from an earlier version.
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
      if (!isWithoutGroup(stored)) {
        if (!isStructureOf(stored, group)) return { state: 'not-empty' };
        const missing = findMissingPart(stored, group);
        if (missing) await writeContent(transaction, missing);
        const accessCount = await completeAccess(transaction, group);
        const roleCount = await completeRoles(transaction, group);
        return missing || accessCount + roleCount > 0 ? { state: 'completed', added: missing ?? NOTHING, accessCount, roleCount } : { state: 'not-empty' };
      }
      await waitForPeople(transaction);
      const taken = findTakenPhone(await readAccess(transaction), group.access ?? []);
      if (taken?.phone) return { state: 'phone-taken', phone: formatPhone(taken.phone), by: stored.users.find(({ id }) => id === taken.userId)?.name ?? '' };
      await writeStructure(transaction, group);
      await writeContent(transaction, { ...group, users: group.users.filter(({ id }) => !stored.users.some((user) => user.id === id)) });
      await completeAccess(transaction, group);
      await completeRoles(transaction, group);
      return { state: 'filled', hadPeople: !isEmpty(stored) };
    });
  } finally {
    await client.end();
  }
}
