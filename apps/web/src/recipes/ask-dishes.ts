import { z } from 'zod';

import { askServer, type ServerAnswer } from '../lib/ask-server.ts';
import { exactNumberSchema } from '../lib/exact-number.ts';
import { createMemory } from '../lib/use-question.ts';
import { recipeSchema } from './ask-preparations.ts';

const dishesSchema = z.object({
  /** In the venue, by the clock of the database. */
  today: z.iso.date(),
  /** By name. */
  dishes: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      brandName: z.string(),
      /** The one of today. Null if there is none yet, and not there for somebody who does not see the prices. */
      price: exactNumberSchema.nullish(),
      /** Their output are portions. Not there for somebody who sees only the menu: the page leaves them out. */
      recipes: z.array(recipeSchema).default([]),
    }),
  ),
});

export type DishesReport = z.infer<typeof dishesSchema>;
export type Dish = DishesReport['dishes'][number];

/** The list and the form of a recipe use the same answer. */
export const dishesMemory = createMemory<DishesReport>();

export function askDishes(request: typeof fetch): Promise<ServerAnswer<DishesReport>> {
  return askServer(request, '/api/dishes', dishesSchema);
}
