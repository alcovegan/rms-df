import { type Decimal, decimal, findNumberProblem, type NumberProblem, RECIPE_QUANTITY, takeForCooking } from '@rms/domain';
import { z } from 'zod';

import { readEntered, toNumberText } from '../forms/entered-number.ts';
import type { Ingredient, Recipe } from '../recipes/ask-preparations.ts';
import type { Choices, StockRow } from '../stock/ask-stock.ts';

/** What a person has chosen and typed, right or wrong. Nothing chosen is an empty text. */
export const enteredCookingSchema = z.object({
  userId: z.string(),
  warehouseId: z.string(),
  preparationId: z.string(),
  /** How much has come out. */
  quantity: z.string(),
});
export type EnteredCooking = z.infer<typeof enteredCookingSchema>;

export const cookingBodySchema = z.object({
  id: z.string(),
  warehouseId: z.string(),
  happenedAt: z.string(),
  preparationId: z.string(),
  quantity: z.string(),
  recipeId: z.string(),
});
export type CookingBody = z.infer<typeof cookingBodySchema>;

export function hasCookingContent({ preparationId, quantity }: EnteredCooking): boolean {
  return preparationId !== '' || quantity.trim() !== '';
}

/** An ingredient, how much of it goes away and how much there is. */
export interface Need extends Pick<Ingredient, 'stockItemId' | 'name' | 'unit'> {
  /** Undefined until somebody says how much has come out. */
  readonly needed: Decimal | undefined;
  /** Undefined until the stock of the chosen warehouse is known. */
  readonly available: Decimal | undefined;
  readonly isLacking: boolean;
}

/** The ingredients of a recipe for the quantity that has really come out. The server takes exactly the same. */
export function takenBy({ output, ingredients }: Recipe, made: Decimal): Map<string, Decimal> {
  const quantities = { output: decimal(output), ingredients: ingredients.map(({ stockItemId, quantity }) => ({ stockItemId, quantity: decimal(quantity) })) };
  return new Map(takeForCooking(quantities, made).map(({ stockItemId, quantity }) => [stockItemId, quantity]));
}

/** `stock`: undefined while nobody knows it. What is not in it has never been in the warehouse. */
export function findNeeds(recipe: Recipe, quantity: string, stock: readonly StockRow[] | undefined): Need[] {
  const made = readEntered(quantity, RECIPE_QUANTITY);
  const taken = made && takenBy(recipe, made);
  const zero = decimal('0');
  // Below zero there is as little to take as at zero.
  const inStock = stock && new Map(stock.map((row) => [row.stockItemId, zero.isMoreThan(row.quantity) ? zero : decimal(row.quantity)]));
  return recipe.ingredients.map(({ stockItemId, name, unit }) => {
    const needed = taken?.get(stockItemId);
    const available = inStock && (inStock.get(stockItemId) ?? zero);
    return { stockItemId, name, unit, needed, available, isLacking: Boolean(needed && available && needed.isMoreThan(available)) };
  });
}

export interface CookingMistakes {
  readonly isUserMissing: boolean;
  readonly isWarehouseMissing: boolean;
  readonly preparation?: 'missing' | 'no_recipe';
  readonly quantity?: NumberProblem | 'lacking';
  readonly count: number;
}

/** Everything that keeps the cooking from being sent. `recipe`: the one in force today. */
export function findCookingMistakes(
  { userId, warehouseId, preparationId, quantity }: EnteredCooking,
  { users, warehouses, stockItems }: Choices,
  recipe: Recipe | undefined,
  needs: readonly Need[],
): CookingMistakes {
  const isUserMissing = !users.some(({ id }) => id === userId);
  const isWarehouseMissing = !warehouses.some(({ id }) => id === warehouseId);
  const isChosen = stockItems.some(({ id, kind }) => id === preparationId && kind === 'preparation');
  const withoutRecipe = recipe ? undefined : 'no_recipe';
  const preparation = isChosen ? withoutRecipe : 'missing';
  const lacking = needs.some(({ isLacking }) => isLacking) ? 'lacking' : undefined;
  const wrongQuantity = findNumberProblem(toNumberText(quantity), RECIPE_QUANTITY) ?? lacking;
  return {
    isUserMissing,
    isWarehouseMissing,
    ...(preparation && { preparation }),
    ...(wrongQuantity && { quantity: wrongQuantity }),
    count: [isUserMissing, isWarehouseMissing, preparation, wrongQuantity].filter(Boolean).length,
  };
}

/** Only for a cooking without mistakes. */
export function toCookingBody(id: string, happenedAt: string, entered: EnteredCooking, recipeId: string): CookingBody {
  const { warehouseId, preparationId, quantity } = entered;
  return { id, warehouseId, happenedAt, preparationId, quantity: toNumberText(quantity), recipeId };
}
