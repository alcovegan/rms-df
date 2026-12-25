import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { expect, test, vi } from 'vitest';

import type { Database } from '../database/database.ts';
import { createCostingStore } from './costing-store.ts';

/** A database with one checksum of all facts. Counts how often it is asked which shifts were made with other ones. */
function setUp(commits: readonly boolean[]) {
  const waiting = [...commits];
  let comparisons = 0;
  const execute = async (): Promise<{ rows: object[] }> => {
    asked += 1;
    if (asked === 1) return { rows: [{ checksum: 'the same' }] };
    comparisons += 1;
    return { rows: [] };
  };
  let asked = 0;
  const inCostingTransaction: Database['inCostingTransaction'] = async (work) => {
    asked = 0;
    const result = await work({ execute } as unknown as NodePgDatabase);
    if (waiting.shift() === false) throw new Error('Connection terminated');
    return result;
  };
  return { store: createCostingStore({ inCostingTransaction, onUselessState: vi.fn<() => void>() }), comparisons: () => comparisons };
}

test('shifts are compared with the facts once, and again only if there are other facts', async () => {
  const { store, comparisons } = setUp([true, true]);
  await store.noticeNewFacts();
  await store.noticeNewFacts();

  expect(comparisons()).toBe(1);
});

test('a comparison whose commit was lost has never happened: otherwise old costs would pass for calculated', async () => {
  const { store, comparisons } = setUp([false, true]);
  await expect(store.noticeNewFacts()).rejects.toThrow('Connection terminated');
  await store.noticeNewFacts();

  expect(comparisons()).toBe(2);
});
