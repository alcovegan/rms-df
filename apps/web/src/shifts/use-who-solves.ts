import { NEW_RECIPE_ADDRESS, OPENING_ADDRESS } from '@/addresses.ts';
import type { Where } from '@/session/person-context.ts';
import { useOpening } from '@/use-opens.ts';
import { whoDoesForGroup, whoDoesIt } from '@/who-does-it.ts';

import type { DishProblem } from './ask-shift.ts';

/** Who can do something about a dish without a cost, if the person themself cannot. `where`: the venue that has sold it. */
export function useWhoSolves(where: Where): (problem: DishProblem) => string | undefined {
  const openingOf = useOpening();
  return (problem) => {
    if (problem === 'no_recipe') return whoDoesForGroup('recipe', openingOf(NEW_RECIPE_ADDRESS));
    return problem === 'no_price_yet' && openingOf(OPENING_ADDRESS, where) !== 'open' ? whoDoesIt.opening : undefined;
  };
}
