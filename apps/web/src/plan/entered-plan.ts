import { FOOD_COST_TARGET, findNumberProblem, type NumberProblem } from '@rms/domain';
import { z } from 'zod';

import { toNumberText } from '../forms/entered-number.ts';

/** What a person has chosen and typed, right or wrong. */
export const enteredPlanSchema = z.object({ userId: z.string(), percent: z.string() });
export type EnteredPlan = z.infer<typeof enteredPlanSchema>;

export const planBodySchema = z.object({ id: z.string(), venueId: z.string(), percent: z.string() });
export type PlanBody = z.infer<typeof planBodySchema>;

export interface PlanMistakes {
  readonly isUserMissing: boolean;
  readonly percent?: NumberProblem;
  readonly count: number;
}

/** Everything that keeps the target from being sent. */
export function findPlanMistakes({ userId, percent: entered }: EnteredPlan, users: readonly { readonly id: string }[]): PlanMistakes {
  const isUserMissing = !users.some(({ id }) => id === userId);
  const percent = findNumberProblem(toNumberText(entered), FOOD_COST_TARGET);
  return { isUserMissing, ...(percent && { percent }), count: [isUserMissing, percent].filter(Boolean).length };
}

/** Only for a target without mistakes. */
export function toPlanBody(id: string, venueId: string, { percent }: EnteredPlan): PlanBody {
  return { id, venueId, percent: toNumberText(percent) };
}
