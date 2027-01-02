import { type Decimal, decimal, foodCostOf as calculateFoodCost, sumOf } from '@rms/domain';

import { type costedSales, SALE_PROBLEMS, type shiftCosts, type shiftVersions, type StockItemKind, type Unit } from '../database/schema.ts';
import { groupBySale, type ShiftToCost, type SoldLine, type SoldTogether } from './shift-sales.ts';

/* What a person sees of the costs of a shift. Numbers are exact, as text. Only a food cost is rounded. */

const MONEY_DECIMAL_PLACES = 10;
const ZERO = decimal('0');

export interface Costing {
  readonly state: 'calculated' | 'calculating';
  /** Null if the cost of no sale is known. */
  readonly cost: string | null;
  /** In percent. Null without a cost or without a revenue. */
  readonly foodCost: string | null;
  readonly revenueWithoutCost: string;
}

/** Why a cost is not known. If several are true, the first one counts. */
export const DISH_PROBLEMS = [...SALE_PROBLEMS, 'no_price_yet'] as const;
export type DishProblem = (typeof DISH_PROBLEMS)[number];

export interface SoldDish {
  readonly dishCode: string | null;
  readonly dishName: string | null;
  readonly dish: MenuDish | null;
  readonly quantity: string;
  readonly sum: string;
  readonly cost: string | null;
  readonly foodCost: string | null;
  readonly problem: DishProblem | null;
  /** What had no price yet when a part of the portions was sold. The API always tells it, empty if there is nothing to name. */
  readonly missing?: MissingItem[];
}

export interface MissingItem {
  readonly stockItemId: string;
  readonly name: string;
}

export interface MenuDish {
  readonly id: string;
  readonly name: string;
}

export interface TakenItem {
  readonly stockItemId: string;
  readonly name: string;
  readonly unit: Unit;
  readonly kind: StockItemKind;
  readonly quantity: string;
  readonly cost: string;
}

/** Of a shift in a list for somebody who does not see costs: the field is gone and not empty. */
export function withoutCosting<Shift extends { readonly costing?: unknown }>({ costing: _costing, ...shift }: Shift): Omit<Shift, 'costing'> {
  return shift;
}

/** The same of a whole shift. Why a cost is not known would say something about it too. */
export function withoutCosts<Details extends { readonly costing?: unknown; readonly dishes: readonly SoldDish[]; readonly taken: readonly TakenItem[] }>({ dishes, taken, ...shift }: Details) {
  return {
    ...withoutCosting(shift),
    dishes: dishes.map(({ cost: _cost, foodCost: _foodCost, problem: _problem, missing: _missing, ...dish }) => dish),
    taken: taken.map(({ cost: _cost, ...item }) => item),
  };
}

export function foodCostOf(cost: string | null, revenue: Decimal): string | null {
  return calculateFoodCost(cost === null ? undefined : decimal(cost), revenue)?.toString() ?? null;
}

type Version = Pick<typeof shiftVersions.$inferSelect, 'id' | 'revision' | 'total'>;
type StoredCosts = Omit<typeof shiftCosts.$inferSelect, 'shiftId'>;

const CALCULATING: Costing = { state: 'calculating', cost: null, foodCost: null, revenueWithoutCost: '0' };

/** Costs that belong to something else than the version in force are not told at all: nobody could tell that they are old. */
export function describeCosting(version: Version, costs: StoredCosts | null): Costing {
  if (!costs || costs.isOutdated || costs.shiftVersionId !== version.id || costs.revision !== version.revision) return CALCULATING;
  const cost = costs.cost === null ? null : decimal(costs.cost).toString();
  return {
    state: 'calculated',
    cost,
    foodCost: foodCostOf(cost, decimal(version.total)),
    revenueWithoutCost: decimal(costs.revenueWithoutCost).toString(),
  };
}

export interface NamedLine extends SoldLine {
  readonly dishName: string | null;
  /** Null or left out if the receipt has none. */
  readonly receiptNumber?: number | null;
}

export type CalculatedSale = Pick<typeof costedSales.$inferSelect, 'soldAt' | 'dishCode' | 'dishId' | 'problem' | 'cost' | 'taken' | 'costs'>;

function keyOf({ soldAt, dishCode }: Pick<CalculatedSale, 'soldAt' | 'dishCode'>): string {
  return JSON.stringify([soldAt.getTime(), dishCode]);
}

interface SoldPart {
  readonly soldAt: Date;
  readonly lines: readonly NamedLine[];
  readonly dishCode: string | null;
  readonly dishName: string | null;
  readonly quantity: Decimal;
  readonly sum: Decimal;
  readonly sale: CalculatedSale | undefined;
  /** Undefined if it is not known. */
  readonly cost: Decimal | undefined;
}

/** One dish may be sold under two names at the same moment. Its cost is divided by the portions, the last one gets the rest. */
function divideSale({ soldAt, dishCode, lines }: SoldTogether<NamedLine>, sale: CalculatedSale | undefined): SoldPart[] {
  const parts = [...Map.groupBy(lines, ({ dishName }) => dishName)].map(([dishName, own]) => ({
    soldAt,
    lines: own,
    dishCode,
    dishName,
    quantity: sumOf(own.map(({ quantity }) => quantity)),
    sum: sumOf(own.map(({ sum }) => sum)),
    sale,
  }));
  if (!sale || sale.cost === null) return parts.map((part) => ({ ...part, cost: undefined }));
  const portionsOf = ({ quantity }: (typeof parts)[number]) => (quantity.isMoreThan(ZERO) ? quantity : ZERO);
  const portions = sumOf(parts.map(portionsOf));
  let rest = decimal(sale.cost);
  return parts.map((part, index) => {
    const isLast = index === parts.length - 1;
    const share = isLast || !portions.isMoreThan(ZERO) ? rest : decimal(sale.cost ?? '0').timesFraction(portionsOf(part), portions, MONEY_DECIMAL_PLACES, 'half_away_from_zero');
    rest = rest.minus(share);
    return { ...part, cost: share };
  });
}

/** Each once, in the order of the items. */
function findMissing(sales: readonly (CalculatedSale | undefined)[], items: readonly MenuDish[]): MissingItem[] {
  const ids = new Set(sales.flatMap((sale) => sale?.taken.flatMap(({ stockItemId }, index) => (sale.costs?.[index] === null ? stockItemId : [])) ?? []));
  return items.flatMap(({ id, name }) => (ids.has(id) ? { stockItemId: id, name } : []));
}

/** What one shift has sold, as the till tells it and as it was calculated. */
export interface SoldShift {
  readonly lines: readonly NamedLine[];
  /** Undefined as long as the shift is being calculated. */
  readonly sales: readonly CalculatedSale[] | undefined;
  readonly shift: Pick<ShiftToCost, 'closedAt' | 'loadedAt'>;
}

/** Every sale of the shift under every name that it had, with its part of the cost. */
function partsOf({ lines, sales, shift }: SoldShift): SoldPart[] {
  const bySale = new Map(sales?.map((sale) => [keyOf(sale), sale]));
  return groupBySale(lines, shift).flatMap((sold) => divideSale(sold, bySale.get(keyOf(sold))));
}

/** `matches` tells which dish a code is while the shifts are being calculated. */
export interface MenuFacts {
  readonly dishes: ReadonlyMap<string, MenuDish>;
  readonly matches: ReadonlyMap<string, string>;
  /** The ingredients of the sales: what was missing gets its name from there. */
  readonly items?: readonly MenuDish[] | undefined;
}

/**
 * One row for every code and name, over all of the shifts, the largest sum first. No costs at all as long as one of the
 * shifts is being calculated: a part of them would look like all.
 */
export function describeSoldDishes(shifts: readonly SoldShift[], { dishes, matches, items }: MenuFacts): SoldDish[] {
  const isCalculated = shifts.every(({ sales }) => sales !== undefined);
  const parts = shifts.flatMap(partsOf);
  const rows = [...Map.groupBy(parts, ({ dishCode, dishName }) => JSON.stringify([dishCode, dishName])).values()].flatMap((own) => {
    const [first] = own;
    if (!first) return [];
    const { dishCode, dishName } = first;
    const dishId = isCalculated ? first.sale?.dishId : matches.get(dishCode ?? '');
    const sum = sumOf(own.map((part) => part.sum));
    const costs = own.flatMap(({ cost }) => cost ?? []);
    const cost = isCalculated && costs.length === own.length ? sumOf(costs).toString() : null;
    const known = own.find(({ sale }) => sale?.problem)?.sale?.problem;
    const problem: DishProblem | null = isCalculated ? (known ?? (cost === null ? 'no_price_yet' : null)) : null;
    const missing = items && findMissing(own.map(({ sale }) => sale), items);
    return [
      {
        sum,
        dishCode,
        dishName,
        dish: dishes.get(dishId ?? '') ?? null,
        quantity: sumOf(own.map(({ quantity }) => quantity)).toString(),
        cost,
        foodCost: foodCostOf(cost, sum),
        problem,
        ...(missing && { missing }),
      },
    ];
  });
  return rows
    .toSorted((one, other) => Number(other.sum.isMoreThan(one.sum)) - Number(one.sum.isMoreThan(other.sum)))
    .map(({ sum, ...row }) => ({ ...row, sum: sum.toString() }));
}

/** The dishes of one shift. */
export function describeDishes(
  lines: readonly NamedLine[],
  sales: readonly CalculatedSale[] | undefined,
  dishes: ReadonlyMap<string, MenuDish>,
  shift: Pick<ShiftToCost, 'closedAt' | 'loadedAt'>,
  matches: ReadonlyMap<string, string> = new Map(),
  items?: readonly MenuDish[],
): SoldDish[] {
  return describeSoldDishes([{ lines, sales, shift }], { dishes, matches, items });
}

export interface ShownSale {
  readonly soldAt: string;
  /** Without the receipts that have no number. */
  readonly receiptNumbers: number[];
  readonly quantity: string;
  readonly sum: string;
  readonly cost: string | null;
}

/** All sales of a shift that make up the row of this code and name in `describeSoldDishes`, in no order. */
export function describeSalesOf(sold: SoldShift, wanted: Pick<SoldDish, 'dishCode' | 'dishName'>): ShownSale[] {
  return partsOf(sold)
    .filter(({ dishCode, dishName }) => dishCode === wanted.dishCode && dishName === wanted.dishName)
    .map(({ soldAt, lines, quantity, sum, cost }) => ({
      soldAt: soldAt.toISOString(),
      receiptNumbers: [...new Set(lines.flatMap(({ receiptNumber }) => receiptNumber ?? []))].toSorted((one, other) => one - other),
      quantity: quantity.toString(),
      sum: sum.toString(),
      cost: cost?.toString() ?? null,
    }));
}

export type NamedStockItem = MenuDish & Pick<TakenItem, 'unit' | 'kind'>;

/** In the order of the items. What nobody had counted yet was not taken. */
export function describeTaken(sales: readonly CalculatedSale[], items: readonly NamedStockItem[]): TakenItem[] {
  const amounts = sales.flatMap(({ taken, costs }) =>
    taken.flatMap(({ stockItemId, quantity }, index) => {
      const cost = costs?.[index] ?? null;
      return cost === null ? [] : [{ stockItemId, quantity: decimal(quantity), cost: decimal(cost) }];
    }),
  );
  const byItem = Map.groupBy(amounts, ({ stockItemId }) => stockItemId);
  return items.flatMap(({ id, name, unit, kind }) => {
    const own = byItem.get(id);
    if (!own) return [];
    const [quantity, cost] = [own.map((one) => one.quantity), own.map((one) => one.cost)].map((numbers) => sumOf(numbers).toString()) as [string, string];
    return [{ stockItemId: id, name, unit, kind, quantity, cost }];
  });
}
