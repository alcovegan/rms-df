import { type Decimal, decimal, recipeInForce, sumOf, type TakenIngredient, takeForCooking } from '@rms/domain';

import type { SaleProblem } from '../database/schema.ts';
import type { StoredRecipe } from '../recipes/recipe-store.ts';

export interface SoldLine {
  readonly dishCode: string | null;
  readonly quantity: Decimal;
  readonly sum: Decimal;
  /** Null if the till has not said it. */
  readonly soldAt: Date | null;
}

/** What the version in force of a shift says about its sales. */
export interface ShiftToCost {
  readonly accountingDay: string | null;
  /** Null while it is going on. */
  readonly closedAt: Date | null;
  /** When the version was written the last time. */
  readonly loadedAt: Date;
  /** Of its point of sale. Null if nobody knows it. */
  readonly warehouseId: string | null;
  readonly lines: readonly SoldLine[];
}

/** What people have written down about dishes. */
export interface SaleFacts {
  /** The dish for every code of the till. */
  readonly matches: ReadonlyMap<string, string>;
  /** By dish, in any order. */
  readonly recipes: ReadonlyMap<string, readonly StoredRecipe[]>;
}

/** Everything of one dish that a shift has sold at one moment. */
export interface ShiftSale {
  readonly soldAt: Date;
  readonly dishCode: string | null;
  readonly dishId: string | null;
  readonly recipeId: string | null;
  readonly problem: SaleProblem | null;
  readonly quantity: Decimal;
  readonly sum: Decimal;
  /** What it takes from the stock, whether that is there or not. */
  readonly taken: readonly TakenIngredient[];
}

export interface SoldTogether<Line> {
  readonly soldAt: Date;
  readonly dishCode: string | null;
  readonly lines: readonly Line[];
}

function costOne({ soldAt, dishCode, lines }: SoldTogether<SoldLine>, { accountingDay, warehouseId }: ShiftToCost, { matches, recipes }: SaleFacts): ShiftSale {
  const quantity = sumOf(lines.map((line) => line.quantity));
  const dishId = dishCode === null ? undefined : matches.get(dishCode);
  // The day is the one of the till. Only a shift without sales has none.
  const recipe = dishId === undefined ? undefined : recipeInForce(recipes.get(dishId) ?? [], accountingDay ?? '');
  const findProblem = (): SaleProblem | null => {
    if (dishId === undefined) return 'unmatched';
    if (!recipe) return 'no_recipe';
    return warehouseId === null ? 'no_warehouse' : null;
  };
  const problem = findProblem();
  // The till does not say whether something that was given back had been cooked, so nothing comes back into the stock.
  const isTaking = recipe && problem === null && quantity.isMoreThan(decimal('0'));
  return {
    soldAt,
    dishCode,
    dishId: dishId ?? null,
    recipeId: recipe?.id ?? null,
    problem,
    quantity,
    sum: sumOf(lines.map((line) => line.sum)),
    taken: isTaking ? takeForCooking(recipe, quantity) : [],
  };
}

/**
 * The lines with the same moment and the same code: one sale. What does not know its moment was sold when the shift was
 * closed, and as long as it is open, when it was loaded.
 */
export function groupBySale<Line extends SoldLine>(
  lines: readonly Line[],
  { closedAt, loadedAt }: Pick<ShiftToCost, 'closedAt' | 'loadedAt'>,
): SoldTogether<Line>[] {
  const momentOf = ({ soldAt }: Line): Date => soldAt ?? closedAt ?? loadedAt;
  const groups = Map.groupBy(lines, (line) => JSON.stringify([momentOf(line).getTime(), line.dishCode]));
  return [...groups.values()].flatMap((own) => (own[0] ? [{ soldAt: momentOf(own[0]), dishCode: own[0].dishCode, lines: own }] : []));
}

/** What a shift has sold, moment by moment, and what that takes. Follows from the shift and the facts alone. */
export function salesOf(shift: ShiftToCost, facts: SaleFacts): ShiftSale[] {
  return groupBySale(shift.lines, shift).map((sale) => costOne(sale, shift, facts));
}
