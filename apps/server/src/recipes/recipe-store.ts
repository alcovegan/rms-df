import { decimal, isInCircle, type RecipeLinks } from '@rms/domain';
import { asc, eq, isNotNull } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';

import type { Database } from '../database/database.ts';
import { type AuditedRecipe, auditLog, dishes, recipeIngredients, recipes, stockItems } from '../database/schema.ts';
import { waitForRecipes } from '../database/turns.ts';
import { outdateShiftsWith } from '../stock/costed-sales.ts';
import { nameItems, readItems } from '../stock/document-versions.ts';
import { isSameRecipe, type RecipeToRecord, subjectOf } from './recipe-body.ts';

export type RecipeRefusal =
  | 'recorded_differently'
  | 'not_found'
  /** Goods are bought and not made. */
  | 'wrong_kind_of_item'
  | 'recipe_in_circle';

export type RecipeOutcome =
  { readonly state: 'recorded' | 'repeated' } | { readonly state: 'refused'; readonly reason: RecipeRefusal };

/**
 * Records a recipe together with its entry of the audit log or nothing at all. The same one may be sent again. The shifts
 * that have sold the dish since are to be calculated again: from the answer on none of them passes for calculated.
 */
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
    const { id, validFrom, authorId, recordingOrder, output } = first.recipe;
    return [{ id, validFrom, authorId, recordingOrder, subject: subjectOf(first.recipe), output: decimal(output), ingredients }];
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

/** All recipes of all dishes, by dish. */
export async function readDishRecipes(database: NodePgDatabase): Promise<ReadonlyMap<string, StoredRecipe[]>> {
  const all = toRecipes(await selectRecipes(database).where(isNotNull(recipes.dishId)).orderBy(asc(recipeIngredients.lineNumber)));
  return Map.groupBy(all, ({ subject }) => subject.id);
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
    // A dish is no ingredient, so it is in no circle.
    if (!first?.preparationId) return [];
    const { preparationId, validFrom, recordingOrder } = first;
    return [{ preparationId, validFrom, recordingOrder, ingredientIds: own.filter(({ kind }) => kind === 'preparation').map(({ stockItemId }) => stockItemId) }];
  });
}

async function writeRecipe(database: NodePgDatabase, { id, subject, validFrom, output, authorId, ingredients }: RecipeToRecord): Promise<void> {
  const makes = subject.kind === 'dish' ? { dishId: subject.id } : { preparationId: subject.id };
  await database.insert(recipes).values({ id, ...makes, validFrom, output: output.toString(), authorId });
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

type Subject = { readonly refusal: RecipeRefusal } | { readonly refusal?: undefined; readonly audited: Pick<AuditedRecipe, 'preparation' | 'dish'> };

/** What the recipe makes, as the audit log names it. */
async function checkSubject(database: NodePgDatabase, { subject, validFrom, output, ingredients }: RecipeToRecord): Promise<Subject> {
  if (subject.kind === 'dish') {
    const [dish] = await database.select().from(dishes).where(eq(dishes.id, subject.id));
    return dish ? { audited: { dish: { name: dish.name, portions: output.toString() } } } : { refusal: 'not_found' };
  }
  const [preparation] = await readItems(database, [subject.id]);
  if (!preparation) return { refusal: 'not_found' };
  if (preparation.kind !== 'preparation') return { refusal: 'wrong_kind_of_item' };
  const ingredientIds = ingredients.map(({ stockItemId }) => stockItemId);
  if (isInCircle(await readLinks(database), { preparationId: subject.id, validFrom, ingredientIds, recordingOrder: LAST })) {
    return { refusal: 'recipe_in_circle' };
  }
  return { audited: { preparation: { name: preparation.name, unit: preparation.unit, quantity: output.toString() } } };
}

export function createRecipeRecorder({ inShortTransaction }: Pick<Database, 'inShortTransaction'>): RecordRecipe {
  return (recipe) =>
    inShortTransaction(async (transaction): Promise<RecipeOutcome> => {
      const { id, subject, validFrom, ingredients, authorId } = recipe;

      await waitForRecipes(transaction);
      const earlier = await findRecipe(transaction, id);
      if (earlier) return isSameRecipe(earlier, recipe) ? { state: 'repeated' } : refuse('recorded_differently');

      const items = await readItems(transaction, ingredients.map(({ stockItemId }) => stockItemId));
      if (items.length < ingredients.length) return refuse('not_found');
      const itemOf = nameItems(items);
      const { refusal, ...checked } = await checkSubject(transaction, recipe);
      if (refusal !== undefined) return refuse(refusal);

      await writeRecipe(transaction, recipe);
      if (subject.kind === 'dish') await outdateShiftsWith(transaction, subject.id, validFrom);
      await transaction.insert(auditLog).values({
        userId: authorId,
        action: 'recipe_recorded',
        content: {
          recipeId: id,
          ...('audited' in checked && checked.audited),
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
