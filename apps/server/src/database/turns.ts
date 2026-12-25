import { sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';

/** Kinds of turns. The numbers only have to differ from each other. */
const DOCUMENT_TURN = 1;
const WAREHOUSE_TURN = 2;
const RECIPE_TURN = 3;

/*
 * Turns are taken with advisory locks and not with locks of rows: those need the right to update the table. PostgreSQL
 * gives the turn back at the end of the transaction. Whoever needs several takes them in the order of this file, so nobody
 * waits in a circle.
 */

function waitForTurn(transaction: NodePgDatabase, kind: number, key: string): Promise<unknown> {
  return transaction.execute(sql`select pg_advisory_xact_lock(${kind}, hashtext(${key}))`);
}

/** From here on nobody else records a document or a correction with this id. */
export async function waitForDocument(transaction: NodePgDatabase, id: string): Promise<void> {
  await waitForTurn(transaction, DOCUMENT_TURN, id);
}

/** From here on the documents and the balances of the warehouse belong to this transaction alone. */
export async function waitForWarehouse(transaction: NodePgDatabase, id: string): Promise<void> {
  await waitForTurn(transaction, WAREHOUSE_TURN, id);
}

/** From here on nobody else records any recipe: two of them can make a circle that neither of them has alone. */
export async function waitForRecipes(transaction: NodePgDatabase): Promise<void> {
  await waitForTurn(transaction, RECIPE_TURN, 'all');
}
