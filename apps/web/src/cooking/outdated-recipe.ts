import { findCurrentRecipe, type PreparationsReport } from '../recipes/ask-preparations.ts';

/** The server has said that this recipe is not in force. */
export interface RefusedRecipe {
  readonly preparationId: string;
  readonly recipeId: string;
}

/** Whether the page still has the recipes from before that refusal. */
export function isOutdated(report: PreparationsReport, refused: RefusedRecipe | undefined): boolean {
  return refused !== undefined && findCurrentRecipe(report, refused.preparationId)?.id === refused.recipeId;
}
