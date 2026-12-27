import { type Decimal, decimal, type RecordedSale, type WarehouseCalculation } from '@rms/domain';
import { and, asc, eq, exists, getTableColumns, gte, inArray, lt, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';

import { costedSales, shiftCosts, shifts, shiftVersions } from '../database/schema.ts';

/*
 * What the till has sold out of a warehouse, as rows of that warehouse. They are written and changed only in its turn, so
 * together with the documents they are everything that its calculation needs.
 */

/** One JSON parameter with so many rows stays far within the time limit of a statement. */
const ROWS_PER_UPDATE = 5_000;

export type CostedSale = typeof costedSales.$inferSelect & { readonly tillShiftId: string };

export function selectSales(transaction: NodePgDatabase) {
  return transaction
    .select({ ...getTableColumns(costedSales), tillShiftId: shifts.tillShiftId })
    .from(costedSales)
    .innerJoin(shifts, eq(shifts.id, costedSales.shiftId));
}

/** Which part of a history. What happens at `since` belongs to it, what happens at `until` does not. */
export interface Period {
  readonly since?: Date | undefined;
  readonly until?: Date | undefined;
}

/** All rows of the warehouse, or only those of the period. Also those that take nothing. In no order. */
export function readSales(transaction: NodePgDatabase, warehouseId: string, { since, until }: Period): Promise<CostedSale[]> {
  return selectSales(transaction).where(
    and(eq(costedSales.warehouseId, warehouseId), since && gte(costedSales.soldAt, since), until && lt(costedSales.soldAt, until)),
  );
}

/** Undefined for a sale that has nothing to do with the stock. */
export function toSaleEntry({ problem, soldAt, tillShiftId, dishCode, taken }: CostedSale): RecordedSale | undefined {
  // Without a code there is no match, and without a match there is no recipe.
  if (problem !== null || dishCode === null) return undefined;
  const ingredients = taken.map(({ stockItemId, quantity }) => ({ stockItemId, quantity: decimal(quantity) }));
  return { kind: 'sale', happenedAt: soldAt, tillShiftId, dishCode, ingredients };
}

function textOf(number: Decimal | undefined): string | null {
  return number?.toString() ?? null;
}

interface NewCost {
  readonly row_order: number;
  readonly costs: readonly (string | null)[];
  readonly cost: string | null;
}

/** The rows whose costs are not what has been calculated. */
function findNewCosts(
  sales: ReadonlyMap<RecordedSale, CostedSale>,
  calculated: WarehouseCalculation['sales'],
): { readonly costs: NewCost[]; readonly shiftIds: ReadonlySet<string> } {
  const costs: NewCost[] = [];
  const shiftIds = new Set<string>();
  for (const [entry, { ofIngredients, total }] of calculated) {
    const row = sales.get(entry);
    if (!row) throw new Error('A sale was calculated that is not in the warehouse');
    const next: NewCost = { row_order: row.rowOrder, costs: ofIngredients.map(textOf), cost: textOf(total) };
    const isSame = JSON.stringify(row.costs) === JSON.stringify(next.costs) && (row.cost === null ? null : decimal(row.cost).toString()) === next.cost;
    if (isSame) continue;
    costs.push(next);
    shiftIds.add(row.shiftId);
  }
  return { costs, shiftIds };
}

/** Whoever changes several shifts takes them in this order, so nobody waits in a circle. */
export async function lockShiftCosts(transaction: NodePgDatabase, shiftIds: readonly string[]): Promise<void> {
  if (shiftIds.length === 0) return;
  await transaction
    .select({ shiftId: shiftCosts.shiftId })
    .from(shiftCosts)
    .where(inArray(shiftCosts.shiftId, [...shiftIds]))
    .orderBy(asc(shiftCosts.shiftId))
    .for('update');
}

/** Adds the costs of the sales up again. Whether a shift is calculated is not decided here. The rows have to be locked. */
export async function sumUpShifts(transaction: NodePgDatabase, shiftIds: readonly string[]): Promise<void> {
  if (shiftIds.length === 0) return;
  const totals = transaction
    .select({
      shiftId: shiftCosts.shiftId,
      cost: sql<string | null>`sum(${costedSales.cost})`.as('known_cost'),
      withoutCost: sql<string>`coalesce(sum(${costedSales.sum}) filter (where ${costedSales.cost} is null), 0)`.as('unknown_revenue'),
    })
    .from(shiftCosts)
    .leftJoin(costedSales, eq(costedSales.shiftId, shiftCosts.shiftId))
    .where(inArray(shiftCosts.shiftId, [...shiftIds]))
    .groupBy(shiftCosts.shiftId)
    .as('totals');
  await transaction
    .update(shiftCosts)
    .set({ cost: sql`${totals.cost}`, revenueWithoutCost: sql`${totals.withoutCost}` })
    .from(totals)
    .where(eq(shiftCosts.shiftId, totals.shiftId));
}

/** Writes the costs that are not the same any more. Returns the shifts whose sums have to be made again. */
export async function writeSaleCosts(
  transaction: NodePgDatabase,
  sales: ReadonlyMap<RecordedSale, CostedSale>,
  calculated: WarehouseCalculation['sales'],
): Promise<ReadonlySet<string>> {
  const { costs, shiftIds } = findNewCosts(sales, calculated);
  for (let start = 0; start < costs.length; start += ROWS_PER_UPDATE) {
    const rows = JSON.stringify(costs.slice(start, start + ROWS_PER_UPDATE));
    await transaction.execute(sql`
      update ${costedSales} set costs = next.costs, cost = next.cost
      from json_to_recordset(${rows}::json) as next(row_order bigint, costs json, cost numeric)
      where ${costedSales.rowOrder} = next.row_order`);
  }
  return shiftIds;
}

/** The costs of these shifts are not to be believed any more, until they are calculated again. */
export async function outdateShifts(transaction: NodePgDatabase, shiftIds: readonly string[]): Promise<void> {
  if (shiftIds.length === 0) return;
  await lockShiftCosts(transaction, shiftIds);
  await transaction.update(shiftCosts).set({ isOutdated: true }).where(inArray(shiftCosts.shiftId, [...shiftIds]));
}

/** The shifts that have sold the dish on a day or later. Only in the turn of the recipes. */
export async function outdateShiftsWith(transaction: NodePgDatabase, dishId: string, since: string): Promise<void> {
  const sold = transaction
    .select({ found: sql`1` })
    .from(costedSales)
    .where(and(eq(costedSales.shiftId, shiftCosts.shiftId), eq(costedSales.dishId, dishId)));
  const rows = await transaction
    .select({ shiftId: shiftCosts.shiftId })
    .from(shiftCosts)
    .innerJoin(shiftVersions, eq(shiftVersions.id, shiftCosts.shiftVersionId))
    .where(and(gte(shiftVersions.accountingDay, since), exists(sold)));
  await outdateShifts(transaction, rows.map(({ shiftId }) => shiftId));
}
