import { useCallback, useEffect, useSyncExternalStore } from 'react';

import { PageHeading } from '@/components/PageHeading.tsx';
import { usePersonalForm } from '@/forms/personal-forms.ts';
import { useIsHeld } from '@/lib/held.ts';
import { createMemory, PAUSE_MS, type QuestionView, useQuestion } from '@/lib/use-question.ts';
import { askPreparations, preparationsMemory, type PreparationsReport } from '@/recipes/ask-preparations.ts';
import { NoPreparations } from '@/recipes/NoPreparations.tsx';
import { isComplete } from '@/stock/ask-stock.ts';
import { ChoicesTrouble } from '@/stock/ChoicesTrouble.tsx';
import { useChoices } from '@/stock/use-choices.ts';
import { useSuggestedWarehouse } from '@/stock/use-suggested-warehouse.ts';
import { KEEPING } from '@/stock/warehouse-uses.ts';

import { askWarehouse, type WarehouseReport } from './ask-warehouse.ts';
import { cookingFormOf, type CookingFormState } from './cooking-form.ts';
import { CookingFields } from './CookingFields.tsx';
import { isOutdated } from './outdated-recipe.ts';
import { RecordedCooking } from './RecordedCooking.tsx';
import { cookingFate, cookingTexts } from './texts.ts';

const stockMemory = createMemory<WarehouseReport>();
const askRecipes = () => askPreparations(fetch);
/** All recipes come every time, and that is a lot for the mobile internet. The server refuses an outdated one anyway. */
const RECIPES_PAUSE_MS = 30_000;

export function CookingPage() {
  const cookingForm = usePersonalForm(cookingFormOf);
  const formState = useSyncExternalStore(cookingForm.subscribe, cookingForm.getState);
  useEffect(() => cookingForm.open(), [cookingForm]);
  const { warehouseId } = formState.entered;
  const askStock = useCallback(() => askWarehouse(fetch, warehouseId), [warehouseId]);
  const stock = useQuestion(stockMemory, askStock);
  // Another one after every refusal because of the recipe, and then the recipes are asked for at once.
  const refusedRecipe = cookingForm.getRefusedRecipe();
  const recipesPause = useCallback(
    (report: PreparationsReport) => (isOutdated(report, refusedRecipe) ? PAUSE_MS : RECIPES_PAUSE_MS),
    [refusedRecipe],
  );
  const recipes = useQuestion(preparationsMemory, askRecipes, recipesPause);
  const { phase } = formState;

  return (
    <>
      <PageHeading explanation={phase.name === 'editing' && cookingTexts.explanation}>{cookingTexts.heading}</PageHeading>
      {phase.name === 'recorded' ? (
        <RecordedCooking {...phase} report={recipes.data} onNext={cookingForm.startNext} />
      ) : (
        <OpenCooking formState={formState} recipes={recipes} stock={stock} />
      )}
    </>
  );
}

interface OpenCookingProps {
  readonly formState: CookingFormState;
  readonly recipes: QuestionView<PreparationsReport>;
  readonly stock: QuestionView<WarehouseReport>;
}

/** The form itself, as soon as there is something to choose from and something to cook. */
function OpenCooking({ formState, recipes, stock }: OpenCookingProps) {
  const cookingForm = usePersonalForm(cookingFormOf);
  const { phase } = formState;
  const refusal = phase.name === 'editing' ? phase.refusal : undefined;
  const lists = useChoices(refusal === 'not_found', KEEPING);
  const { choices } = lists;
  // How much there is was told to somebody with another role. What was typed stays.
  const isHeld = useIsHeld();
  useSuggestedWarehouse(cookingForm.suggestWarehouse, choices);

  if (recipes.data?.preparations.length === 0) return <NoPreparations />;
  if (recipes.data && choices && isComplete(choices)) {
    return <CookingFields form={cookingForm} formState={formState} choices={choices} report={recipes.data} recipesState={recipes.state} stock={isHeld ? { ...stock, data: undefined } : stock} />;
  }
  return (
    <ChoicesTrouble state={lists.state === 'answered' ? recipes.state : lists.state} isGroupMissing={choices !== undefined && !isComplete(choices)}>
      {phase.name === 'unknown' && cookingFate.unknownWithoutForm}
    </ChoicesTrouble>
  );
}
