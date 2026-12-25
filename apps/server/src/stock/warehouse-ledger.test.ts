import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { expect, test } from 'vitest';

import { costedSales } from '../database/schema.ts';
import type { CostedSale } from './costed-sales.ts';
import { readLedger } from './warehouse-ledger.ts';

const WAREHOUSE = '019b7000-0000-7000-8000-000000000401';
const SOLD: CostedSale = {
  rowOrder: 1,
  warehouseId: WAREHOUSE,
  shiftId: '019b7000-0000-7000-8000-000000000901',
  tillShiftId: 'one',
  soldAt: new Date('2026-12-25T09:00:00.000Z'),
  dishCode: '00012',
  dishId: '019b7000-0000-7000-8000-000000000701',
  recipeId: '019b7000-0000-7000-8000-000000000801',
  problem: null,
  quantity: '1',
  sum: '450',
  taken: [],
  costs: null,
  cost: null,
};

/** A warehouse without documents, with these sales. */
function warehouseWith(sales: readonly CostedSale[]): NodePgDatabase {
  const from = (table: unknown) => {
    const query = { innerJoin: () => query, leftJoin: () => query, where: async () => (table === costedSales ? sales : []) };
    return query;
  };
  return { select: () => ({ from }) } as unknown as NodePgDatabase;
}

test('a sale that takes nothing is counted too: the database counts it, and otherwise no kept state would ever be of use', async () => {
  const unmatched: CostedSale = { ...SOLD, rowOrder: 2, dishId: null, recipeId: null, problem: 'unmatched' };
  const { entries, counted } = await readLedger(warehouseWith([SOLD, unmatched]), WAREHOUSE);

  expect(entries).toHaveLength(1);
  expect(counted.map(({ rowOrder }) => rowOrder)).toEqual([1, 2]);
});
