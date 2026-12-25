import { type Decimal, decimal, RECIPE_QUANTITY, type RecipeQuantities, type TakenIngredient } from '@rms/domain';
import { z } from 'zod';

import { idSchema, numberSchema } from '../stock/document-body.ts';

const MOST_INGREDIENTS = 50;
/** There is no year 0 in PostgreSQL. */
const FIRST_DAY = '0001-01-01';

export const recipeSchema = z
  .object({
    id: idSchema.describe('Made by the phone. The same recipe sent again has the same id'),
    preparationId: idSchema,
    validFrom: z.iso
      .date()
      .refine((day) => day >= FIRST_DAY)
      .describe('A day in the venue, in the past or in the future'),
    output: numberSchema(RECIPE_QUANTITY).describe('How much comes out'),
    ingredients: z
      .array(z.object({ stockItemId: idSchema, quantity: numberSchema(RECIPE_QUANTITY).describe('How much is taken') }))
      .min(1)
      .max(MOST_INGREDIENTS)
      .refine((ingredients) => new Set(ingredients.map(({ stockItemId }) => stockItemId)).size === ingredients.length, {
        error: 'An ingredient can be there only once',
      }),
  })
  .meta({ id: 'NewRecipe' });

/** What a recipe says, whoever keeps it. */
export interface RecipeContent extends RecipeQuantities {
  readonly preparationId: string;
  /** `YYYY-MM-DD` */
  readonly validFrom: string;
  readonly authorId: string;
}

export interface RecipeToRecord extends RecipeContent {
  readonly id: string;
}

export function toRecipe({ ingredients, output, ...about }: z.output<typeof recipeSchema>, authorId: string): RecipeToRecord {
  return {
    ...about,
    authorId,
    output: decimal(output),
    ingredients: ingredients.map(({ stockItemId, quantity }) => ({ stockItemId, quantity: decimal(quantity) })),
  };
}

function isSameNumber(one: Decimal, other: Decimal | undefined): boolean {
  return one.toString() === other?.toString();
}

function isSameIngredient(one: TakenIngredient, other: TakenIngredient | undefined): boolean {
  return one.stockItemId === other?.stockItemId && isSameNumber(one.quantity, other.quantity);
}

/** Whether a recipe is the same one sent again. Values count, not how they are written. */
export function isSameRecipe(one: RecipeContent, other: RecipeContent): boolean {
  return (
    one.preparationId === other.preparationId &&
    one.validFrom === other.validFrom &&
    one.authorId === other.authorId &&
    isSameNumber(one.output, other.output) &&
    one.ingredients.length === other.ingredients.length &&
    one.ingredients.every((ingredient, index) => isSameIngredient(ingredient, other.ingredients[index]))
  );
}
