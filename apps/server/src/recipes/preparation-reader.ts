import { decimal } from '@rms/domain';
import { asc, desc, eq } from 'drizzle-orm';

import type { VenueDay } from '../calendar-day.ts';
import type { Database } from '../database/database.ts';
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

export interface PreparationsReport {
  /** The day in the venue, by the clock of the database. */
  readonly today: string;
  readonly preparations: {
    readonly id: string;
    readonly name: string;
    readonly unit: Unit;
    /** The first one that has begun is in force. */
    readonly recipes: ShownRecipe[];
  }[];
}

export type ReadPreparations = () => Promise<PreparationsReport>;

export interface PreparationReaderOptions extends Pick<Database, 'api' | 'readTime'> {
  readonly dayOf: VenueDay;
}

export function createPreparationReader({ api, readTime, dayOf }: PreparationReaderOptions): ReadPreparations {
  return async () => {
    const [now, preparations, recorded, ingredients] = await Promise.all([
      readTime(),
      api.select().from(stockItems).where(eq(stockItems.kind, 'preparation')).orderBy(asc(stockItems.name), asc(stockItems.id)),
      api
        .select({ recipe: recipes, userName: users.name })
        .from(recipes)
        .innerJoin(users, eq(users.id, recipes.authorId))
        .orderBy(desc(recipes.validFrom), desc(recipes.recordingOrder)),
      api
        .select({ recipeId: recipeIngredients.recipeId, quantity: recipeIngredients.quantity, item: stockItems })
        .from(recipeIngredients)
        .innerJoin(stockItems, eq(stockItems.id, recipeIngredients.stockItemId))
        .orderBy(asc(recipeIngredients.lineNumber)),
    ]);
    const byPreparation = Map.groupBy(recorded, ({ recipe }) => recipe.preparationId);
    const byRecipe = Map.groupBy(ingredients, ({ recipeId }) => recipeId);

    const showRecipe = ({ recipe, userName }: (typeof recorded)[number]): ShownRecipe[] => {
      const own = byRecipe.get(recipe.id);
      // It was recorded between the two questions. The next answer has all of it.
      if (!own) return [];
      const shown = own.map(({ quantity, item: { id, name, unit, kind } }) => ({
        stockItemId: id,
        name,
        unit,
        kind,
        quantity: decimal(quantity).toString(),
      }));
      const { id, validFrom, output, recordedAt } = recipe;
      return [{ id, validFrom, output: decimal(output).toString(), ingredients: shown, userName, recordedAt: recordedAt.toISOString() }];
    };
    return {
      today: dayOf(new Date(now)),
      preparations: preparations.map(({ id, name, unit }) => ({
        id,
        name,
        unit,
        recipes: (byPreparation.get(id) ?? []).flatMap(showRecipe),
      })),
    };
  };
}
