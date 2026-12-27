import { decimal, sumOf } from '@rms/domain';
import { sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';

import { costedSales, saleLines, shiftVersions, stockItems, warehouses } from '../database/schema.ts';
import { DISH_PROBLEMS, type DishProblem } from '../sales/shift-details.ts';

/** Why a part of the revenue has no cost, and which part it is. */
export interface UnknownCost {
  readonly problem: DishProblem;
  readonly revenue: string;
  /** As the till calls them, the largest revenue first. Those without a name are left out. */
  readonly dishNames: string[];
  /** Only of `no_price_yet`: what had no price yet when a part of the portions was sold, by name, once for every warehouse. */
  readonly missing: MissingOnStock[];
}

export interface MissingOnStock {
  readonly stockItemId: string;
  readonly name: string;
  readonly warehouseName: string;
}

interface UnknownRow {
  readonly shiftId: string;
  readonly problem: DishProblem;
  readonly dishName: string | null;
  readonly revenue: string;
}

/**
 * The sales of these versions without a known cost, by the shift, the reason and the name of the dish. A sale has no name of
 * its own, so its lines are looked up: they have the same code and the same moment, found by the rule of `groupBySale`. The
 * program keeps milliseconds of a moment, the database more than that.
 */
async function readUnknownRows(transaction: NodePgDatabase, versionIds: readonly string[]): Promise<UnknownRow[]> {
  const ids = sql.join(versionIds.map((id) => sql`${id}::uuid`), sql`, `);
  const { rows } = await transaction.execute<{ shiftId: string; problem: DishProblem; dishName: string | null; revenue: string }>(sql`
    select ${costedSales.shiftId} as "shiftId", coalesce(${costedSales.problem}, 'no_price_yet') as problem, ${saleLines.dishName} as "dishName", sum(${saleLines.sum})::text as revenue
    from ${costedSales}
      join ${shiftVersions} on ${shiftVersions.shiftId} = ${costedSales.shiftId}
      join ${saleLines} on ${saleLines.shiftVersionId} = ${shiftVersions.id}
        and date_trunc('milliseconds', coalesce(${saleLines.soldAt}, ${shiftVersions.closedAt}, ${shiftVersions.loadedAt})) = ${costedSales.soldAt}
        and ${saleLines.dishCode} is not distinct from ${costedSales.dishCode}
    where ${shiftVersions.id} in (${ids}) and ${costedSales.cost} is null
    group by 1, 2, 3
    order by sum(${saleLines.sum}) desc, 3, 1`);
  return rows;
}

/** What these shifts have sold without a price, by the shift. The place of a cost is that of its ingredient. */
async function readMissing(transaction: NodePgDatabase, shiftIds: readonly string[]): Promise<(MissingOnStock & { readonly shiftId: string })[]> {
  const ids = sql.join(shiftIds.map((id) => sql`${id}::uuid`), sql`, `);
  const { rows } = await transaction.execute<{ shiftId: string; stockItemId: string; name: string; warehouseName: string }>(sql`
    select ${costedSales.shiftId} as "shiftId", ${stockItems.id} as "stockItemId", ${stockItems.name} as name, ${warehouses.name} as "warehouseName"
    from ${costedSales}
      cross join rows from (json_array_elements(${costedSales.taken}), json_array_elements_text(${costedSales.costs})) as amount(taken, cost)
      join ${stockItems} on ${stockItems.id} = (amount.taken ->> 'stockItemId')::uuid
      join ${warehouses} on ${warehouses.id} = ${costedSales.warehouseId}
    where ${costedSales.shiftId} in (${ids}) and ${costedSales.cost} is null and ${costedSales.problem} is null and amount.cost is null
    group by 1, 2, 3, 4, ${warehouses.id}
    order by ${stockItems.name}, ${stockItems.id}, ${warehouses.name}, ${warehouses.id}`);
  return rows;
}

/** Several shifts of a venue may lack the same. */
function eachOnce(missing: readonly MissingOnStock[]): MissingOnStock[] {
  return [...new Map(missing.map(({ stockItemId, name, warehouseName }) => [JSON.stringify([stockItemId, warehouseName]), { stockItemId, name, warehouseName }])).values()];
}

/** `versions`: those in force of shifts that are calculated, with the venue that each of them belongs to. */
export async function readUnknownCosts(transaction: NodePgDatabase, versions: readonly { readonly versionId: string; readonly shiftId: string; readonly venueId: string }[]): Promise<ReadonlyMap<string, UnknownCost[]>> {
  if (versions.length === 0) return new Map();
  const venueOf = new Map(versions.map(({ shiftId, venueId }) => [shiftId, venueId]));
  const rows = await readUnknownRows(transaction, versions.map(({ versionId }) => versionId));
  const lacking = rows.some(({ problem }) => problem === 'no_price_yet') ? await readMissing(transaction, versions.map(({ shiftId }) => shiftId)) : [];
  return new Map(
    [...Map.groupBy(rows, ({ shiftId }) => venueOf.get(shiftId) ?? '')].map(([venueId, own]) => [
      venueId,
      DISH_PROBLEMS.flatMap((problem) => {
        const same = own.filter((row) => row.problem === problem);
        if (same.length === 0) return [];
        const dishNames = [...new Set(same.flatMap(({ dishName }) => dishName ?? []))];
        return [{ problem, revenue: sumOf(same.map(({ revenue }) => decimal(revenue))).toString(), dishNames, missing: problem === 'no_price_yet' ? eachOnce(lacking.filter(({ shiftId }) => venueOf.get(shiftId) === venueId)) : [] }];
      }),
    ]),
  );
}
