import { z } from 'zod';

import { STOCK_ITEM_KINDS } from '../database/schema.ts';
import { exactNumberSchema, unitSchema } from '../stock/stock-schemas.ts';

export const shownRecipeSchema = z
  .object({
    id: z.uuid(),
    validFrom: z.iso.date(),
    output: exactNumberSchema.describe('How much comes out. For a dish these are portions'),
    ingredients: z.array(
      z.object({
        stockItemId: z.uuid(),
        name: z.string(),
        unit: unitSchema,
        kind: z.enum(STOCK_ITEM_KINDS),
        quantity: exactNumberSchema.describe('How much is taken'),
      }),
    ),
    userName: z.string(),
    recordedAt: z.iso.datetime(),
  })
  .meta({ id: 'Recipe' });
