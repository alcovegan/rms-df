import { NEW_RECIPE_ADDRESS, OPENING_ADDRESS } from '../addresses.ts';
import type { Opening } from '../pages.ts';
import type { Where } from '../session/person-context.ts';
import type { DishProblem } from '../shifts/ask-shift.ts';
import { listNames } from '../shifts/cost-reason.ts';
import { whoDoesForGroup, whoDoesIt } from '../who-does-it.ts';
import type { MorningVenue, UnknownCost } from './ask-morning.ts';
import { unknownCostTexts as texts } from './texts.ts';

export interface Reason {
  readonly problem: DishProblem;
  /** «Нет рецептуры: Борщ, Пельмени и ещё 2» */
  readonly text: string;
  /** What to do, or who does it. Undefined if the text says it already. */
  readonly advice?: string;
  readonly way?: { readonly address: string; readonly name: string };
}

type Missing = NonNullable<UnknownCost['missing']>;

/** «На складе «Склад пиццы» не было: Куриное филе, Соус «Цезарь»» */
function nameMissing(missing: Missing): string {
  return [...Map.groupBy(missing, ({ warehouseName }) => warehouseName)]
    .map(([warehouseName, own]) => `${texts.onStock} «${warehouseName}» ${texts.wasNot} ${listNames([...new Set(own.map(({ name }) => name))])}`)
    .join('. ');
}

/** Tells of the address of a form whether the person may use it there. */
type OpeningOf = (address: string, where?: Where) => Opening;

function explain(problem: DishProblem, dishNames: readonly string[], missing: Missing, openingOf: OpeningOf): Reason {
  const names = dishNames.length === 0 ? texts.nameless : listNames(dishNames);
  switch (problem) {
    case 'no_recipe': {
      const who = whoDoesForGroup('recipe', openingOf(NEW_RECIPE_ADDRESS));
      if (who !== undefined) return { problem, text: `${texts.noRecipe} ${names}`, advice: who };
      return { problem, text: `${texts.noRecipe} ${names}`, advice: texts.noRecipeAdvice, way: { address: NEW_RECIPE_ADDRESS, name: texts.writeRecipe } };
    }
    case 'no_price_yet': {
      const words = missing.length > 0 ? { text: nameMissing(missing), advice: texts.missingAdvice } : { text: `${texts.noPrice} ${names}`, advice: texts.noPriceAdvice };
      if (openingOf(OPENING_ADDRESS) !== 'open') return { problem, text: words.text, advice: whoDoesIt.opening };
      return { problem, ...words, way: { address: OPENING_ADDRESS, name: texts.enterOpening } };
    }
    case 'unmatched':
      return { problem, text: `${dishNames.length === 1 ? texts.unmatchedOne : texts.unmatchedMany} ${names}`, advice: texts.unmatchedAdvice };
    case 'no_warehouse':
      return { problem, text: texts.noWarehouse, advice: texts.unmatchedAdvice };
  }
}

/**
 * Every reason once, with the dishes of all venues. `venues`: whose they are. What nobody has recorded is asked for only from somebody who
 * may record it in one of those that lack it.
 */
export function explainUnknownCosts(unknownCosts: readonly UnknownCost[], openingOf: OpeningOf = () => 'open', venues: readonly Pick<MorningVenue, 'id' | 'unknownCosts'>[] = []): Reason[] {
  const lacking = (problem: DishProblem) => venues.filter((venue) => venue.unknownCosts.some((one) => one.problem === problem)).map(({ id }) => id);
  return [...Map.groupBy(unknownCosts, ({ problem }) => problem)].map(([problem, own]) =>
    explain(
      problem,
      [...new Set(own.flatMap(({ dishNames }) => dishNames))],
      own.flatMap(({ missing = [] }) => missing),
      (address) => openingOf(address, lacking(problem)),
    ),
  );
}
