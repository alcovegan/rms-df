import { calculateWarehouse, decimal } from '@rms/domain';
import { and, asc, desc, eq, inArray, isNotNull, isNull, max, ne, or, type SQL, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';

import { costedSales, dishMatches, pointsOfSale, recipes, saleLines, shiftCosts, shiftVersions } from '../database/schema.ts';
import { holdRecipes, waitForWarehouse } from '../database/turns.ts';
import { readDishRecipes } from '../recipes/recipe-store.ts';
import { type CostedSale, lockShiftCosts, selectSales, sumUpShifts } from '../stock/costed-sales.ts';
import { countDifferences } from '../stock/balances.ts';
import { readLedger } from '../stock/warehouse-ledger.ts';
import { type OnUselessState, readHistory, type WarehouseHistory } from '../stock/warehouse-states.ts';
import { readBalances, writeWarehouse } from '../stock/warehouse-writer.ts';
import { type SaleFacts, salesOf, type ShiftSale, type ShiftToCost, type SoldLine } from './shift-sales.ts';
import type { Place } from './write-off.ts';

/*
 * What the shifts in force take from the stock. The exchange saves a shift without looking at the stock. Here its sales
 * become rows of the warehouse, in the turn of that warehouse, and the warehouse is calculated from its rows alone.
 */

/** One statement of PostgreSQL takes 65 535 values, a sale has ten of them. */
const SALES_PER_INSERT = 5_000;
/** Of ids, one value each. */
const IDS_PER_STATEMENT = 50_000;

function chunksOf<T>(all: readonly T[], size: number): T[][] {
  return Array.from({ length: Math.ceil(all.length / size) }, (_, index) => all.slice(index * size, (index + 1) * size));
}

/**
 * Every shift with its version in force, with where it takes from, and with whether its costs are those of that version.
 * `place`: as long as there are rows of the shift in a warehouse, only that warehouse can take them out again, whatever the
 * point of sale says now.
 */
function selectShifts(database: NodePgDatabase) {
  const last = database
    .selectDistinctOn([shiftVersions.shiftId])
    .from(shiftVersions)
    .orderBy(shiftVersions.shiftId, desc(shiftVersions.version))
    .as('last_versions');
  const held = database
    .select({ warehouseId: sql<string | null>`${costedSales.warehouseId}`.as('held_by') })
    .from(costedSales)
    .where(eq(costedSales.shiftId, last.shiftId))
    .limit(1)
    .as('held');
  const place = sql<string | null>`coalesce(${held.warehouseId}, ${pointsOfSale.warehouseId})`;
  const isWaiting = or(isNull(shiftCosts.shiftId), shiftCosts.isOutdated, ne(shiftCosts.shiftVersionId, last.id), ne(shiftCosts.revision, last.revision));
  return { last, held, place, isWaiting };
}

/** Where there are shifts that are not calculated as they are now. */
export async function findPlaces(database: NodePgDatabase): Promise<Place[]> {
  const { last, held, place, isWaiting } = selectShifts(database);
  const rows = await database
    .selectDistinct({ place })
    .from(last)
    .leftJoin(shiftCosts, eq(shiftCosts.shiftId, last.shiftId))
    .leftJoin(pointsOfSale, eq(pointsOfSale.id, last.pointOfSaleId))
    .leftJoinLateral(held, sql`true`)
    .where(isWaiting);
  return rows.map((row) => row.place);
}

interface WaitingShift extends ShiftToCost {
  readonly shiftId: string;
  readonly shiftVersionId: string;
  readonly revision: number;
}

/**
 * The shifts to calculate in this place. In one statement: the exchange may rewrite an open shift at any time, and then its
 * lines must not be taken for those of another revision.
 */
async function readShifts(transaction: NodePgDatabase, wanted: Place, isEverything: boolean): Promise<WaitingShift[]> {
  const { last, held, place, isWaiting } = selectShifts(transaction);
  const isHere = sql`${place} is not distinct from ${wanted}::uuid`;
  const rows = await transaction
    .select({
      shiftId: last.shiftId,
      shiftVersionId: last.id,
      revision: last.revision,
      accountingDay: last.accountingDay,
      closedAt: last.closedAt,
      loadedAt: last.loadedAt,
      warehouseId: pointsOfSale.warehouseId,
      line: { id: saleLines.id, dishCode: saleLines.dishCode, quantity: saleLines.quantity, sum: saleLines.sum, soldAt: saleLines.soldAt },
    })
    .from(last)
    .leftJoin(shiftCosts, eq(shiftCosts.shiftId, last.shiftId))
    .leftJoin(pointsOfSale, eq(pointsOfSale.id, last.pointOfSaleId))
    .leftJoinLateral(held, sql`true`)
    .leftJoin(saleLines, eq(saleLines.shiftVersionId, last.id))
    .where(and(isHere, isEverything ? undefined : isWaiting));
  return [...Map.groupBy(rows, ({ shiftId }) => shiftId).values()].flatMap((own) => {
    if (!own[0]) return [];
    const { line: _line, ...shift } = own[0];
    const lines = own.flatMap(({ line }): SoldLine[] =>
      line ? [{ dishCode: line.dishCode, quantity: decimal(line.quantity), sum: decimal(line.sum), soldAt: line.soldAt }] : [],
    );
    return [{ ...shift, lines }];
  });
}

/** Recipes are only added, so the last one tells whether there is another one now. */
async function findLastRecipe(transaction: NodePgDatabase): Promise<number | null> {
  const [row] = await transaction.select({ last: max(recipes.recordingOrder) }).from(recipes).where(isNotNull(recipes.dishId));
  return row?.last ?? null;
}

async function readFacts(transaction: NodePgDatabase): Promise<SaleFacts> {
  const matches = await transaction.select().from(dishMatches);
  return {
    matches: new Map(matches.map(({ tillDishCode, dishId }) => [tillDishCode, dishId])),
    recipes: await readDishRecipes(transaction),
  };
}

type NewSale = typeof costedSales.$inferInsert;

function toRow({ quantity, sum, taken, ...sale }: ShiftSale, { shiftId, warehouseId }: WaitingShift): NewSale {
  return {
    ...sale,
    shiftId,
    warehouseId,
    quantity: quantity.toString(),
    sum: sum.toString(),
    taken: taken.map((ingredient) => ({ stockItemId: ingredient.stockItemId, quantity: ingredient.quantity.toString() })),
  };
}

/** Everything about a sale that it takes and costs by. Equal rows have equal texts. */
function describeSale({ warehouseId, shiftId, soldAt, dishCode, dishId, recipeId, problem, quantity, sum, taken }: NewSale | CostedSale): string {
  const amounts = [quantity, sum].map((amount) => decimal(amount).toString());
  const ingredients = taken.map((ingredient) => [ingredient.stockItemId, ingredient.quantity]);
  return JSON.stringify([warehouseId, shiftId, soldAt.getTime(), dishCode, dishId, recipeId, problem, amounts, ingredients]);
}

/**
 * Brings the rows of these shifts up to date and leaves alone what has not changed: an open shift grows at every visit to
 * the till, and only its new sales may cost anything. Returns the moment from which on the warehouse is another one.
 */
async function replaceSales(transaction: NodePgDatabase, place: Place, shifts: readonly WaitingShift[]): Promise<Date | undefined> {
  if (shifts.length === 0) return undefined;
  const facts = await readFacts(transaction);
  // A shift that has gone to another warehouse leaves this one. The next round writes it off there.
  const wanted = new Map(
    shifts.filter(({ warehouseId }) => warehouseId === place).flatMap((shift) => salesOf(shift, facts).map((sale) => toRow(sale, shift))).map((row) => [describeSale(row), row]),
  );
  const stored = await selectSales(transaction).where(inArray(costedSales.shiftId, shifts.map(({ shiftId }) => shiftId)));
  const known = new Set(stored.map(describeSale));
  const gone = stored.filter((row) => !wanted.has(describeSale(row)));
  const added = [...wanted].filter(([text]) => !known.has(text)).map(([, row]) => row);

  for (const rows of chunksOf(gone, IDS_PER_STATEMENT)) {
    await transaction.delete(costedSales).where(inArray(costedSales.rowOrder, rows.map(({ rowOrder }) => rowOrder)));
  }
  for (const rows of chunksOf(added, SALES_PER_INSERT)) await transaction.insert(costedSales).values(rows);

  // A state right before the moment of a sale that is gone stands there for no reason any more, so it goes too.
  const moments = [...gone.map(({ soldAt }) => soldAt.getTime() - 1), ...added.map(({ soldAt }) => soldAt.getTime())];
  return moments.length === 0 ? undefined : new Date(moments.reduce((one, other) => Math.min(one, other)));
}

/** The numbers of these shifts are those of their versions now. The others only have other sums. */
async function writeShifts(transaction: NodePgDatabase, place: Place, shifts: readonly WaitingShift[], changed: ReadonlySet<string>, isOutdated: boolean) {
  const [here, elsewhere] = [shifts.filter(({ warehouseId }) => warehouseId === place), shifts.filter(({ warehouseId }) => warehouseId !== place)];
  const shiftIds = [...new Set([...changed, ...shifts.map(({ shiftId }) => shiftId)])];
  await lockShiftCosts(transaction, shiftIds);
  if (elsewhere.length > 0) await transaction.delete(shiftCosts).where(inArray(shiftCosts.shiftId, elsewhere.map(({ shiftId }) => shiftId)));
  for (const some of chunksOf(here, SALES_PER_INSERT)) {
    await transaction
      .insert(shiftCosts)
      .values(some.map(({ shiftId, shiftVersionId, revision }) => ({ shiftId, shiftVersionId, revision, isOutdated, revenueWithoutCost: '0' })))
      .onConflictDoUpdate({
        target: shiftCosts.shiftId,
        set: { shiftVersionId: sql`excluded.shift_version_id`, revision: sql`excluded.revision`, isOutdated: sql`excluded.is_outdated` },
      });
  }
  await sumUpShifts(transaction, shiftIds);
}

export interface CostingOptions {
  /** Everything of the place from the first document on, as if nothing had ever been calculated. */
  readonly isEverything?: boolean;
  readonly onUselessState: OnUselessState;
}

export interface CostingReport {
  /** How many balances there are in the warehouse, and how many were not as they are now. Nothing if it was not calculated. */
  readonly balances: number;
  readonly differed: number;
}

/**
 * Writes off the shifts of one place that are not calculated as they are now, and calculates the warehouse from the first
 * sale that has really changed. Everything stands in the database: whoever is interrupted here is caught up later.
 */
export async function costPlace(transaction: NodePgDatabase, place: Place, { isEverything = false, onUselessState }: CostingOptions): Promise<CostingReport> {
  await waitForWarehouse(transaction, place);
  const lastRecipe = await findLastRecipe(transaction);
  const shifts = await readShifts(transaction, place, isEverything);
  const from = await replaceSales(transaction, place, shifts);

  let changed: ReadonlySet<string> = new Set();
  let report: CostingReport = { balances: 0, differed: 0 };
  if (place !== null && (from || isEverything)) {
    const history: WarehouseHistory =
      from && !isEverything
        ? await readHistory(transaction, place, from, onUselessState)
        : { start: undefined, ...(await readLedger(transaction, place)) };
    const stored = await readBalances(transaction, place);
    const calculated = calculateWarehouse(history.entries, { start: history.start });
    changed = await writeWarehouse(transaction, place, { ...calculated, history, stored });
    report = { balances: calculated.balances.size, differed: countDifferences(stored, calculated.balances) };
  }

  // Only now, for a moment: people go on recording recipes while a long history is calculated. A recipe that has come
  // meanwhile did not find these shifts, so they are calculated once more.
  await holdRecipes(transaction);
  await writeShifts(transaction, place, shifts, changed, (await findLastRecipe(transaction)) !== lastRecipe);
  return report;
}

/** The ids of all shifts whose rows were made with another match, recipe or warehouse than there is now. */
export async function findShiftsWithOldFacts(database: NodePgDatabase): Promise<string[]> {
  const { rows } = await database.execute<{ shiftId: string }>(sql`
    with sold as (select distinct shift_id, warehouse_id, dish_code, dish_id, recipe_id from ${costedSales})
    select distinct ${shiftCosts.shiftId} as "shiftId"
    from ${shiftCosts}
      join ${shiftVersions} on ${shiftVersions.id} = ${shiftCosts.shiftVersionId}
      join sold on sold.shift_id = ${shiftCosts.shiftId}
      left join ${pointsOfSale} on ${pointsOfSale.id} = ${shiftVersions.pointOfSaleId}
      left join ${dishMatches} on ${dishMatches.tillDishCode} = sold.dish_code
      left join lateral (
        select ${recipes.id} as id from ${recipes}
        where ${recipes.dishId} = ${dishMatches.dishId} and ${recipes.validFrom} <= ${shiftVersions.accountingDay}
        order by ${recipes.validFrom} desc, ${recipes.recordingOrder} desc limit 1
      ) as in_force on true
    where not ${shiftCosts.isOutdated} and (
      sold.warehouse_id is distinct from ${pointsOfSale.warehouseId}
      or sold.dish_id is distinct from ${dishMatches.dishId}
      or sold.recipe_id is distinct from in_force.id)`);
  return rows.map(({ shiftId }) => shiftId);
}

/** Another text whenever somebody has written down a match, a point of sale or a recipe of a dish. */
export async function readFactsChecksum(database: NodePgDatabase): Promise<string> {
  const listOf = (table: SQL, one: SQL) => sql`(select md5(coalesce(string_agg(${one}, ',' order by ${one}), '')) from ${table})`;
  const { rows } = await database.execute<{ checksum: string }>(sql`
    select ${listOf(sql`${dishMatches}`, sql`${dishMatches.tillDishCode} || ' ' || ${dishMatches.dishId}`)}
      || ${listOf(sql`${pointsOfSale}`, sql`${pointsOfSale.id} || ' ' || ${pointsOfSale.warehouseId}`)}
      || (select ' ' || count(*) || ' ' || coalesce(max(${recipes.recordingOrder}), 0) from ${recipes} where ${recipes.dishId} is not null)
      as checksum`);
  return rows[0]?.checksum ?? '';
}

/** Shifts that are calculated, by id, with everything that a person sees of their costs. To compare before and after. */
export async function readShiftSums(database: NodePgDatabase): Promise<Map<string, string>> {
  const rows = await database.select().from(shiftCosts).orderBy(asc(shiftCosts.shiftId));
  return new Map(
    rows.map(({ shiftId, cost, revenueWithoutCost }) => [
      shiftId,
      JSON.stringify([cost === null ? null : decimal(cost).toString(), decimal(revenueWithoutCost).toString()]),
    ]),
  );
}
