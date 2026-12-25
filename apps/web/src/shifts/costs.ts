import type { ExactNumber } from '../lib/exact-number.ts';
import type { Costing } from './ask-shifts.ts';

const ZERO = /^-?0+(\.0+)?$/;

/**
 * What there is to say about the cost of a shift. `unknown`: something was sold, and nobody knows what any of it has cost.
 * That must never look like a cost of nothing. Undefined: nothing was sold, so there is nothing to say.
 */
export type CostView =
  | { readonly state: 'calculating' | 'unknown' }
  | {
      readonly state: 'known';
      readonly cost: ExactNumber;
      /** Null without a revenue. */
      readonly foodCost: ExactNumber | null;
      /** The part of the revenue that the food cost says nothing about. Undefined if it is complete. */
      readonly revenueWithoutCost: ExactNumber | undefined;
    };

export function viewCosts(costing: Costing | undefined, receiptCount: number): CostView | undefined {
  if (!costing) return undefined;
  const { state, cost, foodCost, revenueWithoutCost } = costing;
  if (state === 'calculating') return { state };
  if (cost === null) return receiptCount === 0 ? undefined : { state: 'unknown' };
  return { state: 'known', cost, foodCost, revenueWithoutCost: ZERO.test(revenueWithoutCost) ? undefined : revenueWithoutCost };
}
