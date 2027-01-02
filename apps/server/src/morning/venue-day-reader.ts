import { decimal, isInside, overspendOf, type Scope } from '@rms/domain';
import { and, asc, eq, inArray, type SQL, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';

import { venueInScope } from '../access/scope.ts';
import { addDays } from '../calendar-day.ts';
import { costedSales, dishes, dishMatches, saleLines, venues } from '../database/schema.ts';
import { readToday } from '../purchases/read-today.ts';
import { describeSalesOf, describeSoldDishes, describeTaken, type NamedLine, type NamedStockItem, type ShownSale, type SoldDish, type SoldShift, type TakenItem } from '../sales/shift-details.ts';
import type { CostedShift } from '../sales/shift-reader.ts';
import { type CostedSale, selectSales } from '../stock/costed-sales.ts';
import { readItems } from '../stock/document-versions.ts';
import type { View } from '../users/identify-user.ts';
import { type BroughtItem, readBroughtItems, type SoldItem } from './brought-items.ts';
import { readCauses } from './day-causes.ts';
import { describeFigures, lookAtVenue, overspendOfDay, type ShownCause, type ShownFigures } from './day-figures.ts';
import { type DayShift, readDayShifts } from './day-shifts.ts';
import type { MorningReaderOptions } from './morning-reader.ts';
import { readTargets } from './venues.ts';

const DAYS_OF_WEEK = 7;
const MOST_SALES = 200;
const PRICE_DECIMAL_PLACES = 10;

export interface DayDish extends SoldDish {
  /** Null if the cost of a part of the portions is not known. */
  readonly overspend: string | null;
}

/** What has brought it is left out for whoever does not see the goods receipts of the venue. */
export interface DayItem extends TakenItem, Partial<BroughtItem> {
  readonly averagePrice: string;
}

export interface VenueOnDay extends ShownFigures {
  readonly venue: { readonly id: string; readonly name: string };
  readonly day: string;
  readonly target: string | null;
  readonly causes: ShownCause[];
  /** In the order of opening. */
  readonly shifts: CostedShift[];
  readonly dishes: DayDish[];
  /** What the sales with a known cost have taken, the largest cost first. */
  readonly items: DayItem[];
}

export interface DishSales {
  readonly count: number;
  /** The newest first. */
  readonly sales: (ShownSale & { readonly shiftId: string; readonly shiftNumber: number })[];
}

/** `future`: nobody knows anything about that day. */
export type DayAnswer<T> = T | 'not_found' | 'future';

/** A venue that is not in the scope is not found. */
export interface VenueDayReader {
  readonly readVenueDay: (venueId: string, day: string, view: Pick<View, 'scope' | 'seenIn'>) => Promise<DayAnswer<VenueOnDay>>;
  readonly readDishSales: (venueId: string, day: string, dish: Pick<SoldDish, 'dishCode' | 'dishName'>, scope: Scope) => Promise<DayAnswer<DishSales>>;
}

interface LoadedShift extends SoldShift {
  readonly about: CostedShift;
  readonly sales: readonly CostedSale[] | undefined;
}

/** `code`: only one dish, null for everything that the till has told without a code. Undefined: all of them. */
async function readSold(transaction: NodePgDatabase, shifts: readonly DayShift[], code?: string | null): Promise<LoadedShift[]> {
  if (shifts.length === 0) return [];
  const isWanted = (column: typeof saleLines.dishCode | typeof costedSales.dishCode): SQL | undefined => (code === undefined ? undefined : sql`${column} is not distinct from ${code}`);
  const lines = await transaction
    .select()
    .from(saleLines)
    .where(and(inArray(saleLines.shiftVersionId, shifts.map(({ versionId }) => versionId)), isWanted(saleLines.dishCode)))
    .orderBy(asc(saleLines.id));
  // As long as one of the shifts is being calculated, nothing is said about costs: the rows may belong to what it was before.
  const isCalculated = shifts.every(({ shift }) => shift.costing.state === 'calculated');
  const sales = isCalculated
    ? await selectSales(transaction)
        .where(and(inArray(costedSales.shiftId, shifts.map(({ shift }) => shift.id)), isWanted(costedSales.dishCode)))
        .orderBy(asc(costedSales.soldAt), asc(costedSales.rowOrder))
    : [];
  const linesOf = Map.groupBy(lines, ({ shiftVersionId }) => shiftVersionId);
  const salesOf = Map.groupBy(sales, ({ shiftId }) => shiftId);
  return shifts.map(({ shift, versionId, closedAt, loadedAt }) => ({
    about: shift,
    shift: { closedAt, loadedAt },
    lines: (linesOf.get(versionId) ?? []).map(({ quantity, sum, ...line }): NamedLine => ({ ...line, quantity: decimal(quantity), sum: decimal(sum) })),
    sales: isCalculated ? (salesOf.get(shift.id) ?? []) : undefined,
  }));
}

/** When each item was sold for the last time out of each warehouse. */
function findSoldItems(sales: readonly CostedSale[]): SoldItem[] {
  const found = new Map<string, SoldItem>();
  for (const { warehouseId, soldAt, taken } of sales) {
    if (warehouseId === null) continue;
    for (const { stockItemId } of taken) {
      const key = `${warehouseId} ${stockItemId}`;
      const known = found.get(key);
      if (!known || known.lastSoldAt < soldAt) found.set(key, { warehouseId, stockItemId, lastSoldAt: soldAt });
    }
  }
  return [...found.values()];
}

function describeItems(sales: readonly CostedSale[], items: readonly NamedStockItem[], brought: ReadonlyMap<string, BroughtItem> | undefined): DayItem[] {
  return describeTaken(sales, items)
    .flatMap((item): DayItem[] => {
      const quantity = decimal(item.quantity);
      // A portion may take so little of something that nothing is left of it after ten decimal places.
      if (!quantity.isMoreThan('0')) return [];
      const averagePrice = decimal(item.cost).timesFraction('1', quantity, PRICE_DECIMAL_PLACES, 'half_away_from_zero').toString();
      return [{ ...item, averagePrice, ...(brought && (brought.get(item.stockItemId) ?? { documents: [], hasEarlierDocuments: false })) }];
    })
    .toSorted((one, other) => Number(decimal(other.cost).isMoreThan(one.cost)) - Number(decimal(one.cost).isMoreThan(other.cost)));
}

type Looked = { readonly venue: VenueOnDay['venue'] } | 'not_found' | 'future';

async function findDay(transaction: NodePgDatabase, { dayOf }: MorningReaderOptions, venueId: string, day: string, scope: Scope): Promise<Looked> {
  if (day > (await readToday(transaction, dayOf))) return 'future';
  const [venue] = await transaction.select({ id: venues.id, name: venues.name }).from(venues).where(and(eq(venues.id, venueId), venueInScope(venues.id, scope)));
  return venue ? { venue } : 'not_found';
}

async function readDay(transaction: NodePgDatabase, options: MorningReaderOptions, venueId: string, day: string, { scope, seenIn }: Pick<View, 'scope' | 'seenIn'>): Promise<DayAnswer<VenueOnDay>> {
  const found = await findDay(transaction, options, venueId, day, scope);
  if (typeof found === 'string') return found;
  const onlyThis: Scope = new Set([venueId]);
  const comparedDay = addDays(day, -DAYS_OF_WEEK);
  const target = (await readTargets(transaction, onlyThis)).on(venueId, day);
  const shifts = await readDayShifts(transaction, [day, comparedDay], onlyThis);
  const [own, compared] = [day, comparedDay].map((one) => shifts.filter(({ accountingDay }) => accountingDay === one)) as [DayShift[], DayShift[]];
  const seen = lookAtVenue(own.map(({ shift }) => shift), target);

  const sold = await readSold(transaction, own);
  const sales = sold.flatMap((one) => one.sales ?? []);
  const withCost = sales.filter(({ cost }) => cost !== null);
  const itemIds = [...new Set(sales.flatMap(({ taken }) => taken.map(({ stockItemId }) => stockItemId)))];
  const items = itemIds.length === 0 ? [] : await readItems(transaction, itemIds);
  const menu = await transaction.select({ id: dishes.id, name: dishes.name }).from(dishes);
  const matches = seen.state === 'calculated' ? [] : await transaction.select().from(dishMatches);
  const soldDishes = describeSoldDishes(sold, {
    dishes: new Map(menu.map((dish) => [dish.id, dish])),
    matches: new Map(matches.map(({ tillDishCode, dishId }) => [tillDishCode, dishId])),
    items,
  });
  const overspend = overspendOfDay(seen);
  const causes = overspend?.isMoreThan('0')
    ? await readCauses(transaction, day, options.startOf, new Map([[venueId, { overspend, shiftIds: own.map(({ shift }) => shift.id) }]]))
    : undefined;
  return {
    venue: found.venue,
    day,
    target: target?.toString() ?? null,
    ...describeFigures(seen, lookAtVenue(compared.map(({ shift }) => shift), undefined)),
    causes: causes?.get(venueId) ?? [],
    shifts: own.map(({ shift }) => shift),
    dishes: soldDishes.map((dish) => ({ ...dish, overspend: overspendOf(dish.cost === null ? undefined : decimal(dish.cost), decimal(dish.sum), target)?.toString() ?? null })),
    items: describeItems(withCost, items, isInside(seenIn('goods_receipts'), venueId) ? await readBroughtItems(transaction, findSoldItems(withCost), isInside(seenIn('stock'), venueId)) : undefined),
  };
}

export function createVenueDayReader(options: MorningReaderOptions): VenueDayReader {
  return {
    readVenueDay: (venueId, day, view) => options.inSnapshot((transaction) => readDay(transaction, options, venueId, day, view)),

    readDishSales: (venueId, day, dish, scope) =>
      options.inSnapshot(async (transaction): Promise<DayAnswer<DishSales>> => {
        const found = await findDay(transaction, options, venueId, day, scope);
        if (typeof found === 'string') return found;
        const sold = await readSold(transaction, await readDayShifts(transaction, [day], new Set([venueId])), dish.dishCode);
        const sales = sold
          .flatMap((one) => describeSalesOf(one, dish).map((sale) => ({ shiftId: one.about.id, shiftNumber: one.about.number, ...sale })))
          .toSorted((one, other) => (one.soldAt < other.soldAt ? 1 : Number(one.soldAt !== other.soldAt) * -1));
        return { count: sales.length, sales: sales.slice(0, MOST_SALES) };
      }),
  };
}
