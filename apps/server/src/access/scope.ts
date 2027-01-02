import type { Scope } from '@rms/domain';
import { type SQL, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';

import { pointsOfSale, warehouses } from '../database/schema.ts';

/*
 * The only place that says in SQL what belongs to the venues of a person. Each condition is left out for the whole group, so its
 * questions are the same as if there were no scopes. What belongs to no venue has null there and is in no smaller scope.
 */

type Column = AnyPgColumn | SQL | SQL.Aliased;

/** Of a column with a venue. */
export function venueInScope(venueId: Column, scope: Scope): SQL | undefined {
  // One parameter, however many venues there are.
  return scope === 'group' ? undefined : sql`${venueId} = any(${sql.param([...scope])}::uuid[])`;
}

/** Of a column with a warehouse. */
export function warehouseInScope(warehouseId: Column, scope: Scope): SQL | undefined {
  const isOurs = venueInScope(warehouses.venueId, scope);
  return isOurs && sql`${warehouseId} in (select ${warehouses.id} from ${warehouses} where ${isOurs})`;
}

/** Of a column with a point of sale: a shift belongs to the venue whose warehouse its till takes from. */
export function pointOfSaleInScope(pointOfSaleId: Column, scope: Scope): SQL | undefined {
  const isOurs = warehouseInScope(pointsOfSale.warehouseId, scope);
  return isOurs && sql`${pointOfSaleId} in (select ${pointsOfSale.id} from ${pointsOfSale} where ${isOurs})`;
}

/** For a question that is written as text and needs a condition in any case. */
export function orEverything(condition: SQL | undefined): SQL {
  return condition ?? sql`true`;
}

/** For whoever records: a warehouse that is not in the scope is treated like one that does not exist. Whether it exists in the whole group is found out later. */
export async function mayUseWarehouse(database: NodePgDatabase, warehouseId: string, scope: Scope): Promise<boolean> {
  const isOurs = warehouseInScope(sql`${warehouseId}::uuid`, scope);
  if (!isOurs) return true;
  const { rows } = await database.execute<{ isOurs: boolean }>(sql`select ${isOurs} as "isOurs"`);
  return rows[0]?.isOurs ?? false;
}
