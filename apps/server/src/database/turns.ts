import { sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';

/** Kinds of turns. The numbers only have to differ from each other. */
const DOCUMENT_TURN = 1;
const WAREHOUSE_TURN = 2;
const RECIPE_TURN = 3;
const SUPPLIER_TURN = 4;
const TARGET_TURN = 5;
const STRUCTURE_TURN = 6;
const PEOPLE_TURN = 7;
const SIGN_IN_TURN = 8;

/*
 * Turns are taken with advisory locks and not with locks of rows: those need the right to update the table. PostgreSQL
 * gives the turn back at the end of the transaction. Whoever needs several takes them in the order of this file, and several
 * warehouses in the order of their ids, so nobody waits in a circle. After them come the rows of `shift_costs`, in the order of their ids: `stock/costed-sales.ts`.
 */

const ALL_RECIPES = 'all';
const WHOLE_STRUCTURE = 'all';
const ALL_PEOPLE = 'all';
/** The turn of all sales that take from no warehouse, because nobody knows their point of sale. */
const NO_WAREHOUSE = 'none';

function waitForTurn(transaction: NodePgDatabase, kind: number, key: string): Promise<unknown> {
  return transaction.execute(sql`select pg_advisory_xact_lock(${kind}, hashtext(${key}))`);
}

/** From here on nobody else records a document or a correction with this id. */
export async function waitForDocument(transaction: NodePgDatabase, id: string): Promise<void> {
  await waitForTurn(transaction, DOCUMENT_TURN, id);
}

/** From here on the documents, the sales and the balances of the warehouse belong to this transaction alone. */
export async function waitForWarehouse(transaction: NodePgDatabase, id: string | null): Promise<void> {
  await waitForTurn(transaction, WAREHOUSE_TURN, id ?? NO_WAREHOUSE);
}

/** Several of them, always in the order of their ids: two people may want the same ones. */
export async function waitForWarehouses(transaction: NodePgDatabase, ids: readonly string[]): Promise<void> {
  for (const id of ids.toSorted()) await waitForWarehouse(transaction, id);
}

/** From here on nobody else records any recipe: two of them can make a circle that neither of them has alone. */
export async function waitForRecipes(transaction: NodePgDatabase): Promise<void> {
  await waitForTurn(transaction, RECIPE_TURN, ALL_RECIPES);
}

/** From here on nobody records a recipe, but others may hold them still at the same time. */
export async function holdRecipes(transaction: NodePgDatabase): Promise<void> {
  await transaction.execute(sql`select pg_advisory_xact_lock_shared(${RECIPE_TURN}, hashtext(${ALL_RECIPES}))`);
}

/** From here on nobody else agrees a price with this supplier, and nobody orders at the prices from before. */
export async function waitForPricesOf(transaction: NodePgDatabase, supplierId: string): Promise<void> {
  await waitForTurn(transaction, SUPPLIER_TURN, supplierId);
}

/** From here on the prices of this supplier stay as they are. Others may order at them at the same time. */
export async function holdPricesOf(transaction: NodePgDatabase, supplierId: string): Promise<void> {
  await transaction.execute(sql`select pg_advisory_xact_lock_shared(${SUPPLIER_TURN}, hashtext(${supplierId}))`);
}

/** From here on nobody else sets the food cost target of this venue: every one is recorded with the one before it. */
export async function waitForTargetsOf(transaction: NodePgDatabase, venueId: string): Promise<void> {
  await waitForTurn(transaction, TARGET_TURN, venueId);
}

/** From here on nobody else adds to the structure of the group or corrects it: two people must not make one name twice. */
export async function waitForStructure(transaction: NodePgDatabase): Promise<void> {
  await waitForTurn(transaction, STRUCTURE_TURN, WHOLE_STRUCTURE);
}

/**
 * From here on nobody else adds or corrects a person, invites one, sets a password or begins a session: a session must not
 * begin with a password that is being replaced.
 */
export async function waitForPeople(transaction: NodePgDatabase): Promise<void> {
  await waitForTurn(transaction, PEOPLE_TURN, ALL_PEOPLE);
}

/** From here on nobody else tries to sign in with this number: of many attempts at once every one counts. */
export async function waitForAttemptsOf(transaction: NodePgDatabase, phone: string): Promise<void> {
  await waitForTurn(transaction, SIGN_IN_TURN, phone);
}
