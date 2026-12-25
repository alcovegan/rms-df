import { decimal } from '@rms/domain';
import { asc, desc, eq } from 'drizzle-orm';

import { brands, dishes, dishPrices } from '../database/schema.ts';
import type { RecipeReaderOptions } from './preparation-reader.ts';
import { readShownRecipes, type ShownRecipe } from './recipe-reader.ts';

export interface DishesReport {
  /** The day in the venue, by the clock of the database. */
  readonly today: string;
  readonly dishes: {
    readonly id: string;
    readonly name: string;
    readonly brandName: string;
    /** The one of today, exact. Null if none has begun yet. */
    readonly price: string | null;
    /** The first one that has begun is in force. */
    readonly recipes: ShownRecipe[];
  }[];
}

export type ReadDishes = () => Promise<DishesReport>;

export function createDishReader({ api, readTime, dayOf }: RecipeReaderOptions): ReadDishes {
  return async () => {
    const [now, menu, prices, recipes] = await Promise.all([
      readTime(),
      api
        .select({ id: dishes.id, name: dishes.name, brandName: brands.name })
        .from(dishes)
        .innerJoin(brands, eq(brands.id, dishes.brandId))
        .orderBy(asc(dishes.name), asc(dishes.id)),
      api.select().from(dishPrices).orderBy(desc(dishPrices.validFrom)),
      readShownRecipes(api, 'dishId'),
    ]);
    const today = dayOf(new Date(now));
    const pricesByDish = Map.groupBy(prices, ({ dishId }) => dishId);
    return {
      today,
      dishes: menu.map(({ id, name, brandName }) => {
        const inForce = pricesByDish.get(id)?.find(({ validFrom }) => validFrom <= today);
        return { id, name, brandName, price: inForce ? decimal(inForce.price).toString() : null, recipes: recipes.get(id) ?? [] };
      }),
    };
  };
}
