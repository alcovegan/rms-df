import { useEffect, useSyncExternalStore } from 'react';

import { RECIPES_ADDRESS } from '@/addresses.ts';
import { AppLink } from '@/components/AppLink.tsx';
import { PageHeading } from '@/components/PageHeading.tsx';
import { usePersonalForm } from '@/forms/personal-forms.ts';
import { RecordedCard } from '@/forms/RecordedCard.tsx';
import { mainButton, secondButton } from '@/lib/button-look.ts';
import { formatCalendarDay } from '@/lib/format.ts';
import { useQuestion } from '@/lib/use-question.ts';
import { isComplete } from '@/stock/ask-stock.ts';
import { ChoicesTrouble } from '@/stock/ChoicesTrouble.tsx';
import { useChoices } from '@/stock/use-choices.ts';

import { askDishes, dishesMemory, type DishesReport } from './ask-dishes.ts';
import { askPreparations, preparationsMemory, type PreparationsReport } from './ask-preparations.ts';
import { NoPreparations } from './NoPreparations.tsx';
import { type RecipeFormState, recipeFormOf, type SentRecipe } from './recipe-form.ts';
import { RecipeFields } from './RecipeFields.tsx';
import { recipeFate, recipeFormTexts } from './texts.ts';

const ask = () => askPreparations(fetch);
const askForDishes = () => askDishes(fetch);
/** The form needs to know the day and what is in force now. Both change seldom. */
const USUAL_PAUSE_MS = 30_000;

export function NewRecipePage() {
  const recipeForm = usePersonalForm(recipeFormOf);
  const formState = useSyncExternalStore(recipeForm.subscribe, recipeForm.getState);
  useEffect(() => recipeForm.open(), [recipeForm]);
  const preparations = useQuestion(preparationsMemory, ask, USUAL_PAUSE_MS);
  const dishes = useQuestion(dishesMemory, askForDishes, USUAL_PAUSE_MS);
  const { phase } = formState;

  return (
    <>
      <PageHeading explanation={phase.name === 'editing' && recipeFormTexts.explanation}>{recipeFormTexts.heading}</PageHeading>
      {phase.name === 'recorded' ? (
        <RecordedRecipe sent={phase.sent} report={preparations.data} menu={dishes.data} />
      ) : (
        <OpenRecipe
          formState={formState}
          state={preparations.state === 'answered' ? dishes.state : preparations.state}
          report={preparations.data}
          menu={dishes.data}
        />
      )}
    </>
  );
}

interface OpenRecipeProps {
  readonly formState: RecipeFormState;
  readonly state: ReturnType<typeof useQuestion>['state'];
  readonly report: PreparationsReport | undefined;
  readonly menu: DishesReport | undefined;
}

function OpenRecipe({ formState, state, report, menu }: OpenRecipeProps) {
  const recipeForm = usePersonalForm(recipeFormOf);
  const { phase } = formState;
  const refusal = phase.name === 'editing' ? phase.refusal : undefined;
  const lists = useChoices(refusal === 'user_unknown' || refusal === 'not_found');
  const { choices } = lists;

  if (report?.preparations.length === 0 && menu?.dishes.length === 0) return <NoPreparations />;
  if (report && menu && choices && isComplete(choices)) {
    return <RecipeFields form={recipeForm} formState={formState} choices={choices} report={report} dishes={menu.dishes} />;
  }
  return (
    <ChoicesTrouble state={lists.state === 'answered' ? state : lists.state} isGroupMissing={choices !== undefined && !isComplete(choices)}>
      {phase.name === 'unknown' && recipeFate.unknownWithoutForm}
    </ChoicesTrouble>
  );
}

interface RecordedRecipeProps extends Pick<OpenRecipeProps, 'report' | 'menu'> {
  readonly sent: SentRecipe;
}

function RecordedRecipe({ sent, report, menu }: RecordedRecipeProps) {
  const { startNext } = usePersonalForm(recipeFormOf);
  const { preparationId, dishId, validFrom } = sent.body;
  const name = [...(report?.preparations ?? []), ...(menu?.dishes ?? [])].find(({ id }) => id === (dishId ?? preparationId))?.name;
  return (
    <RecordedCard
      heading={recipeFormTexts.recorded}
      actions={
        <>
          <AppLink href={RECIPES_ADDRESS} className={mainButton}>
            {recipeFormTexts.openRecipes}
          </AppLink>
          <button type="button" onClick={startNext} className={secondButton}>
            {recipeFormTexts.next}
          </button>
        </>
      }
    >
      {name !== undefined && report && (
        <p className="text-base wrap-anywhere">
          <span className="font-medium">{name}</span>, {recipeFormTexts.validFrom.toLowerCase()}{' '}
          <span className="num">{formatCalendarDay(validFrom, report.today)}</span>
        </p>
      )}
    </RecordedCard>
  );
}
