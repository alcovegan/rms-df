import { createHash } from 'node:crypto';

import { calculateWarehouse, CALCULATION_VERSION, type StockBalance, type WarehouseState } from '@rms/domain';
import { and, desc, eq, gt, lt, lte, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';

import { costedSales, documentVersions, stockStates } from '../database/schema.ts';
import { balanceOf, toStoredBalances } from './balances.ts';
import { type CountedRow, type Ledger, readLedger } from './warehouse-ledger.ts';

/*
 * Kept states of a warehouse. They only save time and are never believed: a state counts only if nobody has written into
 * it, if the calculation is still the same, and if exactly the rows are there from which it was made. Documents are only
 * added, a correction as one more version, so their number is enough to notice a new one. A sale that has changed is another
 * row with another number, so the number and the sum of these numbers notice it. A state is made with what was counted in the
 * very rows that were calculated, never by a second question. Otherwise the calculation begins at the first document, and
 * all states of the warehouse are made again.
 */

type StateRow = typeof stockStates.$inferSelect;

export interface KeptState extends WarehouseState {
  /** How many versions of documents are older than the moment of the state. */
  readonly earlierVersions: number;
  /** The same for the sales: their number and the sum of their `row_order`. */
  readonly earlierSales: string;
}

const NO_SALES = '0 0';

/** Only which one it is: what is in it is the business of the restaurant. */
export type UselessState = Pick<StateRow, 'warehouseId' | 'before'>;
export type OnUselessState = (state: UselessState) => void;

function checksumOf({ warehouseId, before, earlierVersions, earlierSales, balances }: Omit<StateRow, 'checksum'>): string {
  const content = JSON.stringify([CALCULATION_VERSION, warehouseId, before.toISOString(), earlierVersions, earlierSales, balances]);
  return createHash('sha256').update(content).digest('hex');
}

export function toStateRow(warehouseId: string, { before, balances }: WarehouseState, earlierVersions: number, earlierSales = NO_SALES): StateRow {
  const content = { warehouseId, before, earlierVersions, earlierSales, balances: toStoredBalances(balances) };
  return { ...content, checksum: checksumOf(content) };
}

/** Undefined if the state is of no use. `earlierVersions` and `earlierSales` are those that there are now. */
export function readState(
  row: StateRow,
  earlierVersions: number,
  onUselessState: OnUselessState,
  earlierSales = NO_SALES,
): KeptState | undefined {
  if (row.earlierVersions !== earlierVersions || row.earlierSales !== earlierSales || row.checksum !== checksumOf(row)) {
    onUselessState({ warehouseId: row.warehouseId, before: row.before });
    return undefined;
  }
  const balances = new Map(row.balances.map((balance) => [balance.stockItemId, balanceOf(balance)]));
  return { before: row.before, earlierVersions, earlierSales, balances };
}

type Counted = Pick<KeptState, 'earlierVersions' | 'earlierSales'>;

/** What there is now before a moment. Both numbers come from indexes. */
async function countEarlier(transaction: NodePgDatabase, warehouseId: string, before: Date): Promise<Counted> {
  const earlierVersions = await transaction.$count(
    documentVersions,
    and(eq(documentVersions.warehouseId, warehouseId), lt(documentVersions.happenedAt, before)),
  );
  const [sales] = await transaction
    .select({ counted: sql<string>`count(*) || ' ' || coalesce(sum(${costedSales.rowOrder}), 0)` })
    .from(costedSales)
    .where(and(eq(costedSales.warehouseId, warehouseId), lt(costedSales.soldAt, before)));
  return { earlierVersions, earlierSales: sales?.counted ?? NO_SALES };
}

/** What a state at a moment remembers of the rows since the one before it. */
function countUpTo({ earlierVersions, earlierSales }: Counted, rows: readonly CountedRow[]): Counted {
  const [count = 0n, sum = 0n] = earlierSales.split(' ').map(BigInt);
  const orders = rows.flatMap(({ rowOrder }) => (rowOrder === undefined ? [] : [BigInt(rowOrder)]));
  return {
    earlierVersions: rows.reduce((total, { versions = 0 }) => total + versions, earlierVersions),
    earlierSales: `${count + BigInt(orders.length)} ${orders.reduce((total, order) => total + order, sum)}`,
  };
}

export interface WarehouseHistory extends Ledger {
  /** The last state that a change at this moment leaves as it is. Undefined: it begins at the first document. */
  readonly start: KeptState | undefined;
}

/** The last state at a moment or before it, if it is still right. */
export async function findState(
  transaction: NodePgDatabase,
  warehouseId: string,
  moment: Date | undefined,
  onUselessState: OnUselessState,
): Promise<KeptState | undefined> {
  const [row] = await transaction
    .select()
    .from(stockStates)
    .where(and(eq(stockStates.warehouseId, warehouseId), moment && lte(stockStates.before, moment)))
    .orderBy(desc(stockStates.before))
    .limit(1);
  if (!row) return undefined;
  const { earlierVersions, earlierSales } = await countEarlier(transaction, warehouseId, row.before);
  return readState(row, earlierVersions, onUselessState, earlierSales);
}

/** All that a change at the moment needs to know about the warehouse: what has happened since the state before it. */
export async function readHistory(
  transaction: NodePgDatabase,
  warehouseId: string,
  moment: Date,
  onUselessState: OnUselessState,
): Promise<WarehouseHistory> {
  const start = await findState(transaction, warehouseId, moment, onUselessState);
  return { start, ...(await readLedger(transaction, warehouseId, { since: start?.before })) };
}

/**
 * What was in the warehouse right before a moment. Whoever only asks says nothing about a state that is of no use: the next
 * one who writes into the warehouse does, and makes it again.
 */
export async function readBalancesBefore(transaction: NodePgDatabase, warehouseId: string, moment: Date): Promise<ReadonlyMap<string, StockBalance>> {
  const start = await findState(transaction, warehouseId, moment, () => {});
  const { entries } = await readLedger(transaction, warehouseId, { since: start?.before, until: moment });
  return calculateWarehouse(entries, { start }).balances;
}

/** Puts these states in the place of all that come after `start`. `counted` are the rows from which they were calculated. */
export async function replaceStates(
  transaction: NodePgDatabase,
  warehouseId: string,
  { start, counted }: Pick<WarehouseHistory, 'start' | 'counted'>,
  states: readonly WarehouseState[],
): Promise<void> {
  await transaction.delete(stockStates).where(and(eq(stockStates.warehouseId, warehouseId), start && gt(stockStates.before, start.before)));
  const inOrder = counted.toSorted((one, other) => one.happenedAt.getTime() - other.happenedAt.getTime());
  let earlier: Counted = start ?? { earlierVersions: 0, earlierSales: NO_SALES };
  let next = 0;
  // One by one: a state may be large, and every statement has its time limit.
  for (const state of states) {
    const end = inOrder.findIndex(({ happenedAt }, index) => index >= next && happenedAt >= state.before);
    earlier = countUpTo(earlier, inOrder.slice(next, end));
    next = end;
    await transaction.insert(stockStates).values(toStateRow(warehouseId, state, earlier.earlierVersions, earlier.earlierSales));
  }
}
