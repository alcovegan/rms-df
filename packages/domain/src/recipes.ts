import type { Decimal } from './decimal.ts';

/** A division that does not end is cut there. Never rounded up: otherwise three thirds would take more than the whole. */
const TAKEN_DECIMAL_PLACES = 10;

export interface TakenIngredient {
  readonly stockItemId: string;
  readonly quantity: Decimal;
}

/** What goes in and what comes out are two numbers: a part of it stays in the pot. */
export interface RecipeQuantities {
  readonly output: Decimal;
  readonly ingredients: readonly TakenIngredient[];
}

/** What a cooking takes if so much has come out, and a sale of so many portions. */
export function takeForCooking({ output, ingredients }: RecipeQuantities, made: Decimal): TakenIngredient[] {
  return ingredients.map(({ stockItemId, quantity }) => ({
    stockItemId,
    quantity: quantity.timesFraction(made, output, TAKEN_DECIMAL_PLACES, 'cut'),
  }));
}

export interface DatedRecipe {
  /** A day of the calendar, `YYYY-MM-DD`. */
  readonly validFrom: string;
  /** Grows with every recorded recipe. */
  readonly recordingOrder: number;
}

/** Whether the first one takes the place of the other one on a day on which both could be in force. */
function replaces(one: DatedRecipe, other: DatedRecipe): boolean {
  return one.validFrom === other.validFrom ? one.recordingOrder > other.recordingOrder : one.validFrom > other.validFrom;
}

/** Out of the recipes of one preparation or of one dish, in any order. Prices of a dish are in force the same way. */
export function recipeInForce<T extends DatedRecipe>(recipes: readonly T[], day: string): T | undefined {
  const begun = recipes.filter(({ validFrom }) => validFrom <= day);
  return begun.reduce<T | undefined>((best, recipe) => (best && replaces(best, recipe) ? best : recipe), undefined);
}

export interface RecipeLinks extends DatedRecipe {
  readonly preparationId: string;
  /** Goods may be among them: nothing is made of them, so they do no harm. */
  readonly ingredientIds: readonly string[];
}

/**
 * Whether a new recipe would make a preparation contain itself, directly or through others, on any day. The recorded ones
 * have no circle, so only the days count on which the new one is in force and something begins.
 */
export function isInCircle(recorded: readonly RecipeLinks[], next: RecipeLinks): boolean {
  const byPreparation = Map.groupBy([...recorded, next], ({ preparationId }) => preparationId);
  const inForce = (preparationId: string, day: string) => recipeInForce(byPreparation.get(preparationId) ?? [], day);
  const days = new Set([next, ...recorded].map(({ validFrom }) => validFrom).filter((day) => day >= next.validFrom));

  return [...days]
    .filter((day) => inForce(next.preparationId, day) === next)
    .some((day) => {
      const seen = new Set<string>();
      const waiting = [...next.ingredientIds];
      for (let item = waiting.pop(); item !== undefined; item = waiting.pop()) {
        if (item === next.preparationId) return true;
        if (seen.has(item)) continue;
        seen.add(item);
        waiting.push(...(inForce(item, day)?.ingredientIds ?? []));
      }
      return false;
    });
}
