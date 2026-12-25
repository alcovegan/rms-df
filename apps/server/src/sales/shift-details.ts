import { type Decimal, decimal, sumOf } from '@rms/domain';

import type { costedSales, SaleProblem, shiftCosts, shiftVersions, StockItemKind, Unit } from '../database/schema.ts';
import { groupBySale, type ShiftToCost, type SoldLine } from './shift-sales.ts';

/* What a person sees of the costs of a shift. Numbers are exact, as text. Only a food cost is rounded. */

const FOOD_COST_DECIMAL_PLACES = 1;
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

export type DishProblem = SaleProblem | 'no_price_yet';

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

/** The cost as a part of the revenue in percent, exactly half of the last place away from zero. */
export function foodCostOf(cost: string | null, revenue: Decimal): string | null {
  if (cost === null || !revenue.isMoreThan(ZERO)) return null;
  return decimal(cost).timesFraction('100', revenue, FOOD_COST_DECIMAL_PLACES, 'half_away_from_zero').toString();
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
}

export type CalculatedSale = Pick<typeof costedSales.$inferSelect, 'soldAt' | 'dishCode' | 'dishId' | 'problem' | 'cost' | 'taken' | 'costs'>;

function keyOf({ soldAt, dishCode }: Pick<CalculatedSale, 'soldAt' | 'dishCode'>): string {
  return JSON.stringify([soldAt.getTime(), dishCode]);
}

interface SoldPart {
  readonly dishCode: string | null;
  readonly dishName: string | null;
  readonly quantity: Decimal;
  readonly sum: Decimal;
  readonly sale: CalculatedSale | undefined;
  /** Undefined if it is not known. */
  readonly cost: Decimal | undefined;
}

/** One dish may be sold under two names at the same moment. Its cost is divided by the portions, the last one gets the rest. */
function divideSale(lines: readonly NamedLine[], sale: CalculatedSale | undefined): SoldPart[] {
  const parts = [...Map.groupBy(lines, ({ dishName }) => dishName)].map(([dishName, own]) => ({
    dishCode: own[0]?.dishCode ?? null,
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

/**
 * One row for every code and name, the largest sum first. `sales` is undefined as long as the shift is being calculated:
 * then `matches` tells which dish a code is. `items` are the ingredients of the sales: what was missing gets its name from there.
 */
export function describeDishes(
  lines: readonly NamedLine[],
  sales: readonly CalculatedSale[] | undefined,
  dishes: ReadonlyMap<string, MenuDish>,
  shift: Pick<ShiftToCost, 'closedAt' | 'loadedAt'>,
  matches: ReadonlyMap<string, string> = new Map(),
  items?: readonly MenuDish[],
): SoldDish[] {
  const bySale = new Map(sales?.map((sale) => [keyOf(sale), sale]));
  const parts = groupBySale(lines, shift).flatMap((sold) => divideSale(sold.lines, bySale.get(keyOf(sold))));
  const rows = [...Map.groupBy(parts, ({ dishCode, dishName }) => JSON.stringify([dishCode, dishName])).values()].flatMap((own) => {
    const [first] = own;
    if (!first) return [];
    const { dishCode, dishName } = first;
    const dishId = sales ? first.sale?.dishId : matches.get(dishCode ?? '');
    const sum = sumOf(own.map((part) => part.sum));
    const costs = own.flatMap(({ cost }) => cost ?? []);
    const cost = sales && costs.length === own.length ? sumOf(costs).toString() : null;
    const problem: DishProblem | null = first.sale?.problem ?? (sales && cost === null ? 'no_price_yet' : null);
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

type NamedStockItem = MenuDish & Pick<TakenItem, 'unit' | 'kind'>;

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
