import { decimal, type Scope } from '@rms/domain';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';

import { pointOfSaleInScope } from '../access/scope.ts';
import type { Database } from '../database/database.ts';
import {
  costedSales,
  dishes,
  dishMatches,
  pointsOfSale,
  saleLines,
  shiftCosts,
  shiftVersions,
  stockItems,
  tillExchange,
  warehouses,
} from '../database/schema.ts';
import { selectSales } from '../stock/costed-sales.ts';
import { lastVersions, type LoadedShift, type LoadedShifts } from '../till/shift-store.ts';
import { type Costing, describeCosting, describeDishes, describeTaken, type SoldDish, type TakenItem } from './shift-details.ts';

/** What the API shows in the list. Older shifts stay in the database and have an address of their own. */
const SHOWN_SHIFTS = 100;

export interface CostedShift extends LoadedShift {
  readonly costing: Costing;
}

export interface ShiftDetails extends CostedShift {
  /** Null if nobody has written down where this till works. */
  readonly pointOfSale: { readonly name: string; readonly warehouseName: string } | null;
  readonly dishes: SoldDish[];
  /** What was really taken from the stock, by name. */
  readonly taken: TakenItem[];
  /** The newest first. */
  readonly versions: { readonly version: number; readonly loadedAt: string; readonly receiptCount: number; readonly total: string }[];
}

/** A shift belongs to the venue of its point of sale. One whose venue nobody knows is only in the scope of the whole group. */
export interface ShiftReader {
  /** The newest shifts of the scope, and when the till has answered last. */
  readonly readShifts: (scope: Scope) => Promise<LoadedShifts>;
  /** Undefined if there is no such shift in the scope. */
  readonly readShift: (id: string, scope: Scope) => Promise<ShiftDetails | undefined>;
}

type VersionRow = typeof shiftVersions.$inferSelect;

export function describeShift(version: VersionRow, costs: typeof shiftCosts.$inferSelect | null): CostedShift {
  return {
    id: version.shiftId,
    number: version.number,
    accountingDay: version.accountingDay,
    openedAt: version.openedAt.toISOString(),
    closedAt: version.closedAt?.toISOString() ?? null,
    receiptCount: version.receiptCount,
    total: decimal(version.total).toString(),
    costing: describeCosting(version, costs),
  };
}

/** Of the version in force: an earlier one may not have known its till yet. */
async function isVersionInScope(database: NodePgDatabase, versionId: string, scope: Scope): Promise<boolean> {
  const isOurs = pointOfSaleInScope(shiftVersions.pointOfSaleId, scope);
  if (!isOurs) return true;
  const found = await database.select({ id: shiftVersions.id }).from(shiftVersions).where(and(eq(shiftVersions.id, versionId), isOurs));
  return found.length > 0;
}

async function readDetails(database: NodePgDatabase, id: string, scope: Scope): Promise<ShiftDetails | undefined> {
  const versions = await database.select().from(shiftVersions).where(eq(shiftVersions.shiftId, id)).orderBy(desc(shiftVersions.version));
  const [version] = versions;
  if (!version || !(await isVersionInScope(database, version.id, scope))) return undefined;
  const [costs = null] = await database.select().from(shiftCosts).where(eq(shiftCosts.shiftId, id));
  const shift = describeShift(version, costs);
  const lines = await database.select().from(saleLines).where(eq(saleLines.shiftVersionId, version.id));
  const [pointOfSale = null] =
    version.pointOfSaleId === null
      ? []
      : await database
          .select({ name: pointsOfSale.name, warehouseName: warehouses.name })
          .from(pointsOfSale)
          .innerJoin(warehouses, eq(warehouses.id, pointsOfSale.warehouseId))
          .where(eq(pointsOfSale.id, version.pointOfSaleId));
  // As long as the shift is being calculated, the rows may belong to what it was before.
  const sales = shift.costing.state === 'calculated' ? await selectSales(database).where(eq(costedSales.shiftId, id)).orderBy(asc(costedSales.soldAt)) : undefined;
  const itemIds = [...new Set(sales?.flatMap(({ taken }) => taken.map(({ stockItemId }) => stockItemId)))];
  const items = itemIds.length === 0 ? [] : await database.select().from(stockItems).where(inArray(stockItems.id, itemIds)).orderBy(asc(stockItems.name), asc(stockItems.id));
  const menu = await database.select({ id: dishes.id, name: dishes.name }).from(dishes);
  const matches = sales ? [] : await database.select().from(dishMatches);
  const soldLines = lines.map(({ dishCode, dishName, quantity, sum, soldAt }) => ({ dishCode, dishName, quantity: decimal(quantity), sum: decimal(sum), soldAt }));
  return {
    ...shift,
    pointOfSale,
    dishes: describeDishes(
      soldLines,
      sales,
      new Map(menu.map((dish) => [dish.id, dish])),
      version,
      new Map(matches.map(({ tillDishCode, dishId }) => [tillDishCode, dishId])),
      items,
    ),
    taken: describeTaken(sales ?? [], items),
    versions: versions.map((one) => ({
      version: one.version,
      loadedAt: one.loadedAt.toISOString(),
      receiptCount: one.receiptCount,
      total: decimal(one.total).toString(),
    })),
  };
}

export function createShiftReader({ api, inSnapshot }: Pick<Database, 'api' | 'inSnapshot'>): ShiftReader {
  return {
    async readShifts(scope) {
      const last = lastVersions(api);
      const [rows, [exchange]] = await Promise.all([
        api
          .select()
          .from(last)
          .leftJoin(shiftCosts, eq(shiftCosts.shiftId, last.shiftId))
          .where(pointOfSaleInScope(last.pointOfSaleId, scope))
          .orderBy(desc(last.openedAt), desc(last.shiftId))
          .limit(SHOWN_SHIFTS),
        api.select({ lastSuccessAt: tillExchange.lastSuccessAt }).from(tillExchange),
      ]);
      return {
        lastSuccessAt: exchange?.lastSuccessAt?.toISOString(),
        shifts: rows.map((row) => describeShift(row.last_versions, row.shift_costs)),
      };
    },
    readShift: (id, scope) => inSnapshot((transaction) => readDetails(transaction, id, scope)),
  };
}
