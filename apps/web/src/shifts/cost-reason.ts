import type { DishProblem, MissingItem, SoldDish } from './ask-shift.ts';
import { countNotCosted } from './format.ts';
import { dishProblems, missingTexts, reasonTexts, shiftTexts } from './texts.ts';

/** More of them would hide the numbers of the shift. The rows of the dishes below name all. */
const MOST_NAMES = 3;
const NAMES_BEFORE_THE_REST = 2;

export function listNames(names: readonly string[]): string {
  if (names.length <= MOST_NAMES) return names.join(', ');
  return `${names.slice(0, NAMES_BEFORE_THE_REST).join(', ')} ${reasonTexts.more}\u00A0${names.length - NAMES_BEFORE_THE_REST}`;
}

function explainProblem(problem: DishProblem, dishes: readonly SoldDish[]): string {
  const dishNames = [...new Set(dishes.map(({ dishName }) => dishName ?? shiftTexts.nameless))];
  switch (problem) {
    case 'no_price_yet': {
      const missing = [...new Set(dishes.flatMap((dish) => dish.missing ?? []).map(({ name }) => name))];
      return missing.length === 0 ? dishProblems.no_price_yet.name : `${reasonTexts.noPriceYet} ${listNames(missing)}`;
    }
    case 'no_recipe':
      return `${reasonTexts.noRecipe} ${listNames(dishNames)}`;
    case 'unmatched':
      return `${dishNames.length === 1 ? reasonTexts.unmatchedOne : reasonTexts.unmatchedMany} ${listNames(dishNames)}`;
    case 'no_warehouse':
      return reasonTexts.noWarehouse;
  }
}

/** Why a shift has no cost or an incomplete one, without a full stop. Undefined if no dish has a problem. */
export function explainMissingCost(dishes: readonly SoldDish[]): string | undefined {
  const withProblem = dishes.filter(({ problem }) => problem !== null);
  const [problem, ...others] = new Set(withProblem.flatMap((dish) => dish.problem ?? []));
  if (problem === undefined) return undefined;
  return others.length === 0 ? explainProblem(problem, withProblem) : `${countNotCosted(withProblem.length)}, ${reasonTexts.several}`;
}

/** In the row of the dish: what is wrong and what to do, with the names of all missing ingredients if they are known. `who`: who does it, if the person cannot. */
export function describeProblem(problem: DishProblem, missing: readonly MissingItem[] = [], who?: string): { readonly name: string; readonly advice: string } {
  const isNamed = problem === 'no_price_yet' && missing.length > 0;
  const name = isNamed ? `${missingTexts.name} ${missing.map((one) => one.name).join(', ')}` : dishProblems[problem].name;
  if (who !== undefined) return { name, advice: problem === 'no_price_yet' ? `${missingTexts.why} ${who}` : who };
  if (!isNamed) return dishProblems[problem];
  return {
    name,
    advice: missing.length === 1 ? missingTexts.adviceForOne : missingTexts.adviceForMany,
  };
}
