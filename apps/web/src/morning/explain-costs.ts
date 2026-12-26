import { NEW_RECIPE_ADDRESS, OPENING_ADDRESS } from '../addresses.ts';
import type { DishProblem } from '../shifts/ask-shift.ts';
import { listNames } from '../shifts/cost-reason.ts';
import type { UnknownCost } from './ask-morning.ts';
import { unknownCostTexts as texts } from './texts.ts';

export interface Reason {
  readonly problem: DishProblem;
  /** «Нет рецептуры: Борщ, Пельмени и ещё 2» */
  readonly text: string;
  /** What to do. Undefined if the text says it already. */
  readonly advice?: string;
  readonly way?: { readonly address: string; readonly name: string };
}

function explain(problem: DishProblem, dishNames: readonly string[]): Reason {
  const names = dishNames.length === 0 ? texts.nameless : listNames(dishNames);
  switch (problem) {
    case 'no_recipe':
      return { problem, text: `${texts.noRecipe} ${names}`, advice: texts.noRecipeAdvice, way: { address: NEW_RECIPE_ADDRESS, name: texts.writeRecipe } };
    case 'no_price_yet':
      return { problem, text: `${texts.noPrice} ${names}`, advice: texts.noPriceAdvice, way: { address: OPENING_ADDRESS, name: texts.enterOpening } };
    case 'unmatched':
      return { problem, text: `${dishNames.length === 1 ? texts.unmatchedOne : texts.unmatchedMany} ${names}`, advice: texts.unmatchedAdvice };
    case 'no_warehouse':
      return { problem, text: texts.noWarehouse, advice: texts.unmatchedAdvice };
  }
}

/** Every reason once, with the dishes of all venues. */
export function explainUnknownCosts(unknownCosts: readonly UnknownCost[]): Reason[] {
  return [...Map.groupBy(unknownCosts, ({ problem }) => problem)].map(([problem, own]) => explain(problem, [...new Set(own.flatMap(({ dishNames }) => dishNames))]));
}
