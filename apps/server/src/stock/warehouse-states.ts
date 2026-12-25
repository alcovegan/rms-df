import { createHash } from 'node:crypto';

import { CALCULATION_VERSION, type WarehouseEntry, type WarehouseState } from '@rms/domain';
import { and, desc, eq, gt, gte, lt, lte } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';

import { documentVersions, stockStates } from '../database/schema.ts';
import { balanceOf, toStoredBalances } from './balances.ts';
import { readEntries } from './warehouse-ledger.ts';

/*
 * Kept states of a warehouse. They only save time and are never believed: a state counts only if nobody has written into
 * it, if the calculation is still the same, and if exactly the documents are there from which it was made. Documents are
 * only added, a correction as one more version, so their number is enough to notice a new one. Otherwise the calculation
 * begins at the first document, and all states of the warehouse are made again.
 */

type StateRow = typeof stockStates.$inferSelect;

export interface KeptState extends WarehouseState {
  /** How many versions of documents are older than the moment of the state. */
  readonly earlierVersions: number;
}

/** Only which one it is: what is in it is the business of the restaurant. */
export type UselessState = Pick<StateRow, 'warehouseId' | 'before'>;
export type OnUselessState = (state: UselessState) => void;

function checksumOf({ warehouseId, before, earlierVersions, balances }: Omit<StateRow, 'checksum'>): string {
  const content = JSON.stringify([CALCULATION_VERSION, warehouseId, before.toISOString(), earlierVersions, balances]);
  return createHash('sha256').update(content).digest('hex');
}

export function toStateRow(warehouseId: string, { before, balances }: WarehouseState, earlierVersions: number): StateRow {
  const content = { warehouseId, before, earlierVersions, balances: toStoredBalances(balances) };
  return { ...content, checksum: checksumOf(content) };
}

/** Undefined if the state is of no use. `earlierVersions` are those that there are now. */
export function readState(row: StateRow, earlierVersions: number, onUselessState: OnUselessState): KeptState | undefined {
  if (row.earlierVersions !== earlierVersions || row.checksum !== checksumOf(row)) {
    onUselessState({ warehouseId: row.warehouseId, before: row.before });
    return undefined;
  }
  const balances = new Map(row.balances.map((balance) => [balance.stockItemId, balanceOf(balance)]));
  return { before: row.before, earlierVersions, balances };
}

function countVersions(transaction: NodePgDatabase, warehouseId: string, from: Date | undefined, before: Date): Promise<number> {
  const { warehouseId: owner, happenedAt } = documentVersions;
  return transaction.$count(documentVersions, and(eq(owner, warehouseId), from && gte(happenedAt, from), lt(happenedAt, before)));
}

export interface WarehouseHistory {
  /** The last state that a change at this moment leaves as it is. Undefined: it begins at the first document. */
  readonly start: KeptState | undefined;
  /** What has happened since then, in no order. */
  readonly entries: readonly WarehouseEntry[];
}

/** All that a change at the moment needs to know about the warehouse. */
export async function readHistory(
  transaction: NodePgDatabase,
  warehouseId: string,
  moment: Date,
  onUselessState: OnUselessState,
): Promise<WarehouseHistory> {
  const [row] = await transaction
    .select()
    .from(stockStates)
    .where(and(eq(stockStates.warehouseId, warehouseId), lte(stockStates.before, moment)))
    .orderBy(desc(stockStates.before))
    .limit(1);
  const start = row && readState(row, await countVersions(transaction, warehouseId, undefined, row.before), onUselessState);
  return { start, entries: await readEntries(transaction, warehouseId, start?.before) };
}

/** Puts these states in the place of all that come after `start`. The changed document has to be written already. */
export async function replaceStates(
  transaction: NodePgDatabase,
  warehouseId: string,
  start: KeptState | undefined,
  states: readonly WarehouseState[],
): Promise<void> {
  await transaction.delete(stockStates).where(and(eq(stockStates.warehouseId, warehouseId), start && gt(stockStates.before, start.before)));
  let earlierVersions = start?.earlierVersions ?? 0;
  let from = start?.before;
  // One by one: a state may be large, and every statement has its time limit.
  for (const state of states) {
    earlierVersions += await countVersions(transaction, warehouseId, from, state.before);
    from = state.before;
    await transaction.insert(stockStates).values(toStateRow(warehouseId, state, earlierVersions));
  }
}
