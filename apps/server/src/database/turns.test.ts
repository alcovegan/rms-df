import type { SQL } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { PgDialect } from 'drizzle-orm/pg-core';
import { expect, test } from 'vitest';

import { waitForWarehouses } from './turns.ts';

const [PIZZA, SUSHI, COMMON] = ['019b7000-0000-7000-8000-000000000401', '019b7000-0000-7000-8000-000000000402', '019b7000-0000-7000-8000-000000000403'];

/** The warehouses whose turns are taken, in that order. Nobody asks a database. */
async function turnsOf(ids: readonly string[]): Promise<unknown[]> {
  const taken: unknown[] = [];
  const execute = async (query: SQL): Promise<void> => {
    taken.push(new PgDialect().sqlToQuery(query).params.at(-1));
  };
  await waitForWarehouses({ execute } as unknown as NodePgDatabase, ids);
  return taken;
}

test('two people take the turns of the same warehouses in one order, whatever they have chosen first', async () => {
  expect(await turnsOf([COMMON, PIZZA, SUSHI])).toEqual([PIZZA, SUSHI, COMMON]);
  expect(await turnsOf([SUSHI, COMMON, PIZZA])).toEqual([PIZZA, SUSHI, COMMON]);
});
