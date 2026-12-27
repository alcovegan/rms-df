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

type Missing = NonNullable<UnknownCost['missing']>;

/** «На складе «Склад пиццы» не было: Куриное филе, Соус «Цезарь»» */
function nameMissing(missing: Missing): string {
  return [...Map.groupBy(missing, ({ warehouseName }) => warehouseName)]
    .map(([warehouseName, own]) => `${texts.onStock} «${warehouseName}» ${texts.wasNot} ${listNames([...new Set(own.map(({ name }) => name))])}`)
    .join('. ');
}

function explain(problem: DishProblem, dishNames: readonly string[], missing: Missing): Reason {
  const names = dishNames.length === 0 ? texts.nameless : listNames(dishNames);
  switch (problem) {
    case 'no_recipe':
      return { problem, text: `${texts.noRecipe} ${names}`, advice: texts.noRecipeAdvice, way: { address: NEW_RECIPE_ADDRESS, name: texts.writeRecipe } };
    case 'no_price_yet': {
      const words = missing.length > 0 ? { text: nameMissing(missing), advice: texts.missingAdvice } : { text: `${texts.noPrice} ${names}`, advice: texts.noPriceAdvice };
      return { problem, ...words, way: { address: OPENING_ADDRESS, name: texts.enterOpening } };
    }
    case 'unmatched':
      return { problem, text: `${dishNames.length === 1 ? texts.unmatchedOne : texts.unmatchedMany} ${names}`, advice: texts.unmatchedAdvice };
    case 'no_warehouse':
      return { problem, text: texts.noWarehouse, advice: texts.unmatchedAdvice };
  }
}

/** Every reason once, with the dishes of all venues. */
export function explainUnknownCosts(unknownCosts: readonly UnknownCost[]): Reason[] {
  return [...Map.groupBy(unknownCosts, ({ problem }) => problem)].map(([problem, own]) =>
    explain(
      problem,
      [...new Set(own.flatMap(({ dishNames }) => dishNames))],
      own.flatMap(({ missing = [] }) => missing),
    ),
  );
}
