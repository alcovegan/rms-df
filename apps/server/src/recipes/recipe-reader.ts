import { decimal } from '@rms/domain';
import { asc, desc, eq, isNotNull } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';

import { recipeIngredients, recipes, type StockItemKind, stockItems, type Unit, users } from '../database/schema.ts';

export interface ShownRecipe {
  readonly id: string;
  readonly validFrom: string;
  readonly output: string;
  readonly ingredients: {
    readonly stockItemId: string;
    readonly name: string;
    readonly unit: Unit;
    readonly kind: StockItemKind;
    readonly quantity: string;
  }[];
  readonly userName: string;
  /** ISO 8601 in UTC. */
  readonly recordedAt: string;
}

/** All recipes of all dishes or of all preparations, by what they make. The first one that has begun is in force. */
export async function readShownRecipes(api: NodePgDatabase, of: 'preparationId' | 'dishId'): Promise<ReadonlyMap<string, ShownRecipe[]>> {
  const maker = recipes[of];
  const [recorded, ingredients] = await Promise.all([
    api
      .select({ recipe: recipes, makes: maker, userName: users.name })
      .from(recipes)
      .innerJoin(users, eq(users.id, recipes.authorId))
      .where(isNotNull(maker))
      .orderBy(desc(recipes.validFrom), desc(recipes.recordingOrder)),
    api
      .select({ recipeId: recipeIngredients.recipeId, quantity: recipeIngredients.quantity, item: stockItems })
      .from(recipeIngredients)
      .innerJoin(recipes, eq(recipes.id, recipeIngredients.recipeId))
      .innerJoin(stockItems, eq(stockItems.id, recipeIngredients.stockItemId))
      .where(isNotNull(maker))
      .orderBy(asc(recipeIngredients.lineNumber)),
  ]);
  const byRecipe = Map.groupBy(ingredients, ({ recipeId }) => recipeId);
  const shown = new Map<string, ShownRecipe[]>();
  for (const { recipe, makes, userName } of recorded) {
    const own = byRecipe.get(recipe.id);
    // It was recorded between the two questions. The next answer has all of it.
    if (!own || makes === null) continue;
    const { id, validFrom, output, recordedAt } = recipe;
    shown.set(makes, [
      ...(shown.get(makes) ?? []),
      {
        id,
        validFrom,
        output: decimal(output).toString(),
        ingredients: own.map(({ quantity, item }) => ({
          stockItemId: item.id,
          name: item.name,
          unit: item.unit,
          kind: item.kind,
          quantity: decimal(quantity).toString(),
        })),
        userName,
        recordedAt: recordedAt.toISOString(),
      },
    ]);
  }
  return shown;
}
