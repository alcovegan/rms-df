import { decimal, isInCircle, type RecipeLinks } from '@rms/domain';
import { asc, eq } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';

import type { Database } from '../database/database.ts';
import { auditLog, recipeIngredients, recipes, stockItems } from '../database/schema.ts';
import { waitForRecipes } from '../database/turns.ts';
import { nameItems, readItems } from '../stock/document-versions.ts';
import { isSameRecipe, type RecipeToRecord } from './recipe-body.ts';

export type RecipeRefusal =
  | 'recorded_differently'
  | 'not_found'
  /** Goods are bought and not made. */
  | 'wrong_kind_of_item'
  | 'recipe_in_circle';

export type RecipeOutcome =
  { readonly state: 'recorded' | 'repeated' } | { readonly state: 'refused'; readonly reason: RecipeRefusal };

/** Records a recipe together with its entry of the audit log or nothing at all. The same one may be sent again. */
export type RecordRecipe = (recipe: RecipeToRecord) => Promise<RecipeOutcome>;

export interface StoredRecipe extends RecipeToRecord {
  readonly recordingOrder: number;
}

type RecipeRow = { readonly recipe: typeof recipes.$inferSelect; readonly ingredient: typeof recipeIngredients.$inferSelect };

function toRecipes(rows: readonly RecipeRow[]): StoredRecipe[] {
  return [...Map.groupBy(rows, ({ recipe }) => recipe.id).values()].flatMap((own) => {
    const [first] = own;
    if (!first) return [];
    const ingredients = own.map(({ ingredient: { stockItemId, quantity } }) => ({ stockItemId, quantity: decimal(quantity) }));
    return [{ ...first.recipe, output: decimal(first.recipe.output), ingredients }];
  });
}

function selectRecipes(database: NodePgDatabase) {
  return database
    .select({ recipe: recipes, ingredient: recipeIngredients })
    .from(recipes)
    .innerJoin(recipeIngredients, eq(recipeIngredients.recipeId, recipes.id));
}

/** All recipes of one preparation, in no order. */
export async function readRecipesOf(database: NodePgDatabase, preparationId: string): Promise<StoredRecipe[]> {
  return toRecipes(await selectRecipes(database).where(eq(recipes.preparationId, preparationId)).orderBy(asc(recipeIngredients.lineNumber)));
}

async function findRecipe(database: NodePgDatabase, id: string): Promise<StoredRecipe | undefined> {
  const [recipe] = toRecipes(await selectRecipes(database).where(eq(recipes.id, id)).orderBy(asc(recipeIngredients.lineNumber)));
  return recipe;
}

/** Which preparation goes into which, on every day. Goods are left out: nothing is made of them. */
async function readLinks(database: NodePgDatabase): Promise<RecipeLinks[]> {
  const rows = await database
    .select({
      id: recipes.id,
      preparationId: recipes.preparationId,
      validFrom: recipes.validFrom,
      recordingOrder: recipes.recordingOrder,
      stockItemId: recipeIngredients.stockItemId,
      kind: stockItems.kind,
    })
    .from(recipes)
    .innerJoin(recipeIngredients, eq(recipeIngredients.recipeId, recipes.id))
    .innerJoin(stockItems, eq(stockItems.id, recipeIngredients.stockItemId));
  return [...Map.groupBy(rows, ({ id }) => id).values()].flatMap((own) => {
    const [first] = own;
    if (!first) return [];
    return [{ ...first, ingredientIds: own.filter(({ kind }) => kind === 'preparation').map(({ stockItemId }) => stockItemId) }];
  });
}

async function writeRecipe(database: NodePgDatabase, { id, preparationId, validFrom, output, authorId, ingredients }: RecipeToRecord): Promise<void> {
  await database.insert(recipes).values({ id, preparationId, validFrom, output: output.toString(), authorId });
  await database.insert(recipeIngredients).values(
    ingredients.map(({ stockItemId, quantity }, index) => ({
      recipeId: id,
      lineNumber: index + 1,
      stockItemId,
      quantity: quantity.toString(),
    })),
  );
}

function refuse(reason: RecipeRefusal): RecipeOutcome {
  return { state: 'refused', reason };
}

/** Until the database has given a recipe its place, it comes after all the others. */
const LAST = Number.MAX_SAFE_INTEGER;

export function createRecipeRecorder({ inShortTransaction }: Pick<Database, 'inShortTransaction'>): RecordRecipe {
  return (recipe) =>
    inShortTransaction(async (transaction): Promise<RecipeOutcome> => {
      const { id, preparationId, validFrom, output, ingredients, authorId } = recipe;

      await waitForRecipes(transaction);
      const earlier = await findRecipe(transaction, id);
      if (earlier) return isSameRecipe(earlier, recipe) ? { state: 'repeated' } : refuse('recorded_differently');

      const ingredientIds = ingredients.map(({ stockItemId }) => stockItemId);
      const itemIds = new Set([preparationId, ...ingredientIds]);
      const items = await readItems(transaction, [...itemIds]);
      if (items.length < itemIds.size) return refuse('not_found');
      const itemOf = nameItems(items);
      const preparation = itemOf(preparationId);
      if (preparation.kind !== 'preparation') return refuse('wrong_kind_of_item');
      if (isInCircle(await readLinks(transaction), { preparationId, validFrom, ingredientIds, recordingOrder: LAST })) {
        return refuse('recipe_in_circle');
      }

      await writeRecipe(transaction, recipe);
      await transaction.insert(auditLog).values({
        userId: authorId,
        action: 'recipe_recorded',
        content: {
          recipeId: id,
          preparation: { name: preparation.name, unit: preparation.unit, quantity: output.toString() },
          validFrom,
          lines: ingredients.map(({ stockItemId, quantity }) => {
            const { name, unit } = itemOf(stockItemId);
            return { stockItemId, name, unit, quantity: quantity.toString() };
          }),
        },
      });
      return { state: 'recorded' };
    });
}
