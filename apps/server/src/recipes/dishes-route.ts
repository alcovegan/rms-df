import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';

import { addQuestion } from '../question-route.ts';
import { exactNumberSchema } from '../stock/stock-schemas.ts';
import { seesCommon } from '../users/identify-user.ts';
import type { ReadDishes } from './dish-reader.ts';
import { shownRecipeSchema } from './recipe-schema.ts';

const dishesSchema = z
  .object({
    today: z.iso.date().describe('The day in the venue, by the clock of the database'),
    dishes: z.array(
      z.object({
        id: z.uuid(),
        name: z.string(),
        brandName: z.string(),
        price: exactNumberSchema.nullable().optional().describe('Left out for whoever does not see sale prices. Roubles, the one of today. Null if none has begun yet'),
        recipes: z.array(shownRecipeSchema).optional().describe('Left out for whoever does not see recipes. The first one that has begun is in force'),
      }),
    ),
  })
  .meta({ id: 'Dishes' });

export interface DishesRouteOptions {
  readonly readDishes: ReadDishes;
}

export const dishesRoute: FastifyPluginAsync<DishesRouteOptions> = async (app, { readDishes }) => {
  addQuestion(app, {
    url: '/api/dishes',
    summary: 'Dishes of the brand menus with their prices of today and all recipes',
    access: { section: 'menu', level: 'sees', place: 'group' },
    answer: dishesSchema,
    read: async (request) => {
      const { today, dishes } = await readDishes();
      const [seesPrices, seesRecipes] = [seesCommon(request, 'sale_prices'), seesCommon(request, 'recipes')];
      return { today, dishes: dishes.map(({ price, recipes, ...dish }) => ({ ...dish, ...(seesPrices && { price }), ...(seesRecipes && { recipes }) })) };
    },
  });
};
