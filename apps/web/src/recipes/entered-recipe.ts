import { findNumberProblem, type NumberProblem, RECIPE_QUANTITY } from '@rms/domain';
import { z } from 'zod';

import { toEnteredText, toNumberText } from '../forms/entered-number.ts';
import type { Choices } from '../stock/ask-stock.ts';
import type { Dish } from './ask-dishes.ts';
import type { Preparation, PreparationsReport, Recipe } from './ask-preparations.ts';

/** As the server takes it. */
export const MOST_INGREDIENTS = 50;
/** An earlier year is a mistake of the hand: there was no RMS yet. */
const EARLIEST_DAY = '2000-01-01';

const enteredIngredientSchema = z.object({
  /** Only for this page: tells the rows apart while some of them are added and removed. */
  key: z.string(),
  stockItemId: z.string(),
  quantity: z.string(),
});

/** What a person has chosen and typed, right or wrong. Nothing chosen is an empty text. */
export const enteredRecipeSchema = z.object({
  userId: z.string(),
  /** Empty if the recipe is for a dish. */
  preparationId: z.string(),
  /** Left out or empty if it is for a preparation. */
  dishId: z.string().optional(),
  /** Null until the person touches it: then it means today, whenever the form is sent. Empty while it is not complete. */
  validFrom: z.string().nullable(),
  output: z.string(),
  ingredients: z.array(enteredIngredientSchema).min(1),
  /** The recipe that the numbers were taken from, to say so. */
  begunWith: z.string().nullable(),
  /** The person has written something into the numbers: they must not be replaced any more. */
  isTouched: z.boolean(),
});

export type EnteredIngredient = z.infer<typeof enteredIngredientSchema>;
export type EnteredRecipe = z.infer<typeof enteredRecipeSchema>;

export const recipeBodySchema = z.object({
  id: z.string(),
  /** Exactly one of the two. */
  preparationId: z.string().optional(),
  dishId: z.string().optional(),
  validFrom: z.string(),
  output: z.string(),
  ingredients: z.array(z.object({ stockItemId: z.string(), quantity: z.string() })),
});
export type RecipeBody = z.infer<typeof recipeBodySchema>;

/** What the recipe is for, a dish or a preparation. Empty if nothing is chosen. */
export function chosenIdOf({ preparationId, dishId }: Pick<EnteredRecipe, 'preparationId' | 'dishId'>): string {
  return dishId || preparationId;
}

const ONE_PORTION = '1';

/** The numbers of a recipe as a person would have typed them. Without a recipe there is one empty row, for a dish of one portion. */
export function beginWith(recipe: Recipe | undefined, createKey: () => string, isOfDish = false): Pick<EnteredRecipe, 'output' | 'ingredients' | 'begunWith' | 'isTouched'> {
  const usualOutput = isOfDish ? ONE_PORTION : '';
  const ingredients = recipe?.ingredients.map(({ stockItemId, quantity }) => ({ key: createKey(), stockItemId, quantity: toEnteredText(quantity) }));
  return {
    output: recipe ? toEnteredText(recipe.output) : usualOutput,
    ingredients: ingredients ?? [{ key: createKey(), stockItemId: '', quantity: '' }],
    begunWith: recipe?.id ?? null,
    isTouched: false,
  };
}

/** The other preparation or dish that the numbers were taken from, if the person has changed them and then chosen this one. */
export function findOrigin(entered: EnteredRecipe, { preparations }: PreparationsReport, dishes: readonly Dish[] = []): Preparation | Dish | undefined {
  const origin = [...preparations, ...dishes].find(({ recipes }) => recipes.some(({ id }) => id === entered.begunWith));
  return origin?.id === chosenIdOf(entered) ? undefined : origin;
}

export interface IngredientMistakes {
  readonly stockItemId?: 'missing' | 'repeated' | 'itself';
  readonly quantity?: NumberProblem;
}

export interface RecipeMistakes {
  readonly isUserMissing: boolean;
  /** Neither a preparation nor a dish is chosen. */
  readonly isPreparationMissing: boolean;
  readonly validFrom?: 'day' | 'oldDay';
  readonly output?: NumberProblem;
  /** In the order of the rows. */
  readonly ingredients: readonly IngredientMistakes[];
  readonly count: number;
}

function findItemMistake({ preparationId, ingredients }: EnteredRecipe, index: number, stockItems: Choices['stockItems']) {
  const chosen = ingredients[index]?.stockItemId;
  if (!stockItems.some(({ id }) => id === chosen)) return 'missing';
  if (chosen === preparationId) return 'itself';
  return ingredients.slice(0, index).some(({ stockItemId }) => stockItemId === chosen) ? 'repeated' : undefined;
}

function findDayMistake(day: string | null): 'day' | 'oldDay' | undefined {
  if (day === null) return undefined;
  if (!z.iso.date().safeParse(day).success) return 'day';
  return day < EARLIEST_DAY ? 'oldDay' : undefined;
}

/** Everything that keeps the recipe from being sent. */
export function findRecipeMistakes(
  entered: EnteredRecipe,
  { users, stockItems }: Pick<Choices, 'users' | 'stockItems'>,
  dishes: readonly Pick<Dish, 'id'>[] = [],
): RecipeMistakes {
  const isUserMissing = !users.some(({ id }) => id === entered.userId);
  const isPreparationMissing = entered.dishId
    ? !dishes.some(({ id }) => id === entered.dishId)
    : !stockItems.some(({ id, kind }) => id === entered.preparationId && kind === 'preparation');
  const validFrom = findDayMistake(entered.validFrom);
  const output = findNumberProblem(toNumberText(entered.output), RECIPE_QUANTITY);
  const ingredients = entered.ingredients.map(({ quantity }, index): IngredientMistakes => {
    const itemMistake = findItemMistake(entered, index, stockItems);
    const quantityMistake = findNumberProblem(toNumberText(quantity), RECIPE_QUANTITY);
    return { ...(itemMistake && { stockItemId: itemMistake }), ...(quantityMistake && { quantity: quantityMistake }) };
  });
  const count =
    [isUserMissing, isPreparationMissing, validFrom, output].filter(Boolean).length +
    ingredients.flatMap((mistakes) => Object.keys(mistakes)).length;
  return { isUserMissing, isPreparationMissing, ...(validFrom && { validFrom }), ...(output && { output }), ingredients, count };
}

/** Only for a recipe without mistakes. */
export function toRecipeBody(id: string, { preparationId, dishId, validFrom, output, ingredients }: EnteredRecipe, today: string): RecipeBody {
  return {
    id,
    ...(dishId ? { dishId } : { preparationId }),
    validFrom: validFrom ?? today,
    output: toNumberText(output),
    ingredients: ingredients.map(({ stockItemId, quantity }) => ({ stockItemId, quantity: toNumberText(quantity) })),
  };
}
