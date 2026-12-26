import { type Decimal, decimal, FOOD_COST_TARGET } from '@rms/domain';
import { z } from 'zod';

import { idSchema, numberSchema } from '../stock/document-body.ts';

export const foodCostTargetSchema = z
  .object({
    id: idSchema.describe('Made by the phone. The same target sent again has the same id'),
    venueId: idSchema,
    percent: numberSchema(FOOD_COST_TARGET).describe('Percent of the revenue as text, above 0, at most 100, at most one decimal place'),
  })
  .meta({ id: 'NewFoodCostTarget' });

/** What somebody has decided, whoever keeps it. */
export interface TargetContent {
  readonly venueId: string;
  readonly percent: Decimal;
  readonly authorId: string;
}

export interface TargetToRecord extends TargetContent {
  readonly id: string;
}

export function toTarget({ percent, ...body }: z.output<typeof foodCostTargetSchema>, authorId: string): TargetToRecord {
  return { ...body, percent: decimal(percent), authorId };
}

/** Whether a target is the same one sent again. Values count, not how they are written. */
export function isSameTarget(one: TargetContent, other: TargetContent): boolean {
  return one.venueId === other.venueId && one.percent.toString() === other.percent.toString() && one.authorId === other.authorId;
}
