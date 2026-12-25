import { z } from 'zod';

import { askServer, type ServerAnswer } from '../lib/ask-server.ts';
import { exactNumberSchema } from '../lib/exact-number.ts';
import type { Memory } from '../lib/use-question.ts';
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
      /** The one of today. Null if there is none yet. */
      price: exactNumberSchema.nullable(),
      /** Their output are portions. */
      recipes: z.array(recipeSchema),
    }),
  ),
});

export type DishesReport = z.infer<typeof dishesSchema>;
export type Dish = DishesReport['dishes'][number];

/** The list and the form of a recipe use the same answer. */
export const dishesMemory: Memory<DishesReport> = { data: undefined };

export function askDishes(request: typeof fetch): Promise<ServerAnswer<DishesReport>> {
  return askServer(request, '/api/dishes', dishesSchema);
}
