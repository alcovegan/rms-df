import { drizzle } from 'drizzle-orm/node-postgres';
import { expect, test } from 'vitest';

import { pointsOfSale, purchaseOrders, shiftVersions, warehouses } from '../database/schema.ts';
import { mayUseWarehouse, pointOfSaleInScope, venueInScope, warehouseInScope } from './scope.ts';

/** Never asked: only the text of the question is read. */
const database = drizzle('postgres://nobody@127.0.0.1:1/nothing', { casing: 'snake_case' });
const [RIVER, STATION] = ['019b7000-0000-7000-8000-000000010305', '019b7000-0000-7000-8000-000000010301'];

test('for the whole group there is no condition at all, and nobody is asked whether a warehouse is theirs', async () => {
  expect([venueInScope(warehouses.venueId, 'group'), warehouseInScope(purchaseOrders.warehouseId, 'group'), pointOfSaleInScope(shiftVersions.pointOfSaleId, 'group')]).toEqual([undefined, undefined, undefined]);
  expect(await mayUseWarehouse(database, RIVER, 'group')).toBe(true);
});

test('the venues are one parameter, however many there are, also none', () => {
  for (const ids of [[], [RIVER], [RIVER, STATION]]) {
    const { sql, params } = database.select({ id: warehouses.id }).from(warehouses).where(venueInScope(warehouses.venueId, new Set(ids))).toSQL();
    expect(sql).toMatch(/where "rms"\."warehouses"\."venue_id" = any\(\$1::uuid\[\]\)$/);
    expect(params).toEqual([ids]);
  }
});

test('a till belongs to the venue of its warehouse', () => {
  const { sql } = database.select({ id: pointsOfSale.id }).from(pointsOfSale).where(pointOfSaleInScope(pointsOfSale.id, new Set([RIVER]))).toSQL();
  expect(sql).toContain('in (select "rms"."points_of_sale"."id" from "rms"."points_of_sale" where "rms"."points_of_sale"."warehouse_id" in (select "rms"."warehouses"."id" from "rms"."warehouses" where "rms"."warehouses"."venue_id" = any($1::uuid[])))');
});
