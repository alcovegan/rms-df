import { z } from 'zod';

import { askServer, type ServerAnswer } from '../lib/ask-server.ts';
import { exactNumberSchema } from '../lib/exact-number.ts';
import type { Memory } from '../lib/use-question.ts';
import { unitSchema } from '../stock/units.ts';

const ingredientSchema = z.object({ stockItemId: z.string(), name: z.string(), unit: unitSchema, quantity: exactNumberSchema });
export const recipeSchema = z.object({
  id: z.string(),
  /** A day in the venue, `YYYY-MM-DD`. */
  validFrom: z.iso.date(),
  /** How much comes out. */
  output: exactNumberSchema,
  ingredients: z.array(ingredientSchema),
  userName: z.string(),
});
export const preparationsSchema = z.object({
  /** In the venue, by the clock of the database. */
  today: z.iso.date(),
  /** By name. */
  preparations: z.array(z.object({ id: z.string(), name: z.string(), unit: unitSchema, recipes: z.array(recipeSchema) })),
});

export type Ingredient = z.infer<typeof ingredientSchema>;
export type Recipe = z.infer<typeof recipeSchema>;
export type PreparationsReport = z.infer<typeof preparationsSchema>;
export type Preparation = PreparationsReport['preparations'][number];

/** The list and the form of a recipe use the same answer. */
export const preparationsMemory: Memory<PreparationsReport> = { data: undefined };

export function askPreparations(request: typeof fetch): Promise<ServerAnswer<PreparationsReport>> {
  return askServer(request, '/api/preparations', preparationsSchema);
}

export interface SortedRecipes {
  /** Not yet in force, the latest first. */
  readonly future: readonly Recipe[];
  readonly current: Recipe | undefined;
  /** Replaced, the latest first. */
  readonly earlier: readonly Recipe[];
}

/** The server sends the recipes in such an order that the first one that has begun is in force. */
export function sortRecipes(recipes: readonly Recipe[], today: string): SortedRecipes {
  const future = recipes.filter(({ validFrom }) => validFrom > today);
  const [current, ...earlier] = recipes.filter(({ validFrom }) => validFrom <= today);
  return { future, current, earlier };
}

export function findCurrentRecipe({ today, preparations }: PreparationsReport, preparationId: string): Recipe | undefined {
  return findCurrentOf(preparations, preparationId, today);
}

/** Dishes and preparations have their recipes in the same way. */
export function findCurrentOf(all: readonly { readonly id: string; readonly recipes: readonly Recipe[] }[], id: string, today: string): Recipe | undefined {
  const maker = all.find((one) => one.id === id);
  return maker && sortRecipes(maker.recipes, today).current;
}
