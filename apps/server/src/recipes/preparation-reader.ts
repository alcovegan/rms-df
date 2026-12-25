import { asc, eq } from 'drizzle-orm';

import type { VenueDay } from '../calendar-day.ts';
import type { Database } from '../database/database.ts';
import { stockItems, type Unit } from '../database/schema.ts';
import { readShownRecipes, type ShownRecipe } from './recipe-reader.ts';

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

export interface RecipeReaderOptions extends Pick<Database, 'api' | 'readTime'> {
  readonly dayOf: VenueDay;
}

export function createPreparationReader({ api, readTime, dayOf }: RecipeReaderOptions): ReadPreparations {
  return async () => {
    const [now, preparations, recipes] = await Promise.all([
      readTime(),
      api.select().from(stockItems).where(eq(stockItems.kind, 'preparation')).orderBy(asc(stockItems.name), asc(stockItems.id)),
      readShownRecipes(api, 'preparationId'),
    ]);
    return {
      today: dayOf(new Date(now)),
      preparations: preparations.map(({ id, name, unit }) => ({ id, name, unit, recipes: recipes.get(id) ?? [] })),
    };
  };
}
