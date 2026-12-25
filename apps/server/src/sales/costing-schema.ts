import { z } from 'zod';

import { exactNumberSchema } from '../stock/stock-schemas.ts';

export const costingSchema = z
  .object({
    state: z.enum(['calculated', 'calculating']).describe('"calculating": the costs of what the shift is now are on their way'),
    cost: exactNumberSchema.nullable().describe('Roubles, the sum of the known costs, exact. Null if none is known'),
    foodCost: exactNumberSchema.nullable().describe('The cost in percent of the whole revenue, one decimal place. Null without a cost or a revenue'),
    revenueWithoutCost: exactNumberSchema.describe('Revenue of the sales whose cost is not known'),
  })
  .meta({ id: 'Costing' });
