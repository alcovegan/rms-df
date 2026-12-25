import { useCallback, useEffect, useSyncExternalStore } from 'react';

import { PageHeading } from '@/components/PageHeading.tsx';
import { type Memory, type QuestionView, useQuestion } from '@/lib/use-question.ts';
import { NoPreparations } from '@/recipes/NoPreparations.tsx';
import { isComplete } from '@/stock/ask-stock.ts';
import { ChoicesTrouble } from '@/stock/ChoicesTrouble.tsx';
import { useChoices } from '@/stock/use-choices.ts';
import { useSuggestedWarehouse } from '@/stock/use-suggested-warehouse.ts';

import { askKitchen, type KitchenReport } from './ask-kitchen.ts';
import { cookingForm, type CookingFormState } from './cooking-form.ts';
import { CookingFields } from './CookingFields.tsx';
import { RecordedCooking } from './RecordedCooking.tsx';
import { cookingFate, cookingTexts } from './texts.ts';

const memory: Memory<KitchenReport> = { data: undefined };

export function CookingPage() {
  const formState = useSyncExternalStore(cookingForm.subscribe, cookingForm.getState);
  useEffect(() => cookingForm.open(), []);
  const { warehouseId } = formState.entered;
  const ask = useCallback(() => askKitchen(fetch, warehouseId), [warehouseId]);
  const kitchen = useQuestion(memory, ask);
  const { phase } = formState;

  return (
    <>
      <PageHeading explanation={phase.name === 'editing' && cookingTexts.explanation}>{cookingTexts.heading}</PageHeading>
      {phase.name === 'recorded' ? (
        <RecordedCooking {...phase} report={kitchen.data?.preparations} onNext={cookingForm.startNext} />
      ) : (
        <OpenCooking formState={formState} kitchen={kitchen} />
      )}
    </>
  );
}

interface OpenCookingProps {
  readonly formState: CookingFormState;
  readonly kitchen: QuestionView<KitchenReport>;
}

/** The form itself, as soon as there is something to choose from and something to cook. */
function OpenCooking({ formState, kitchen }: OpenCookingProps) {
  const { phase } = formState;
  const refusal = phase.name === 'editing' ? phase.refusal : undefined;
  const lists = useChoices(refusal === 'user_unknown' || refusal === 'not_found');
  const { choices } = lists;
  useSuggestedWarehouse(cookingForm.suggestWarehouse, choices);

  if (kitchen.data?.preparations.preparations.length === 0) return <NoPreparations />;
  if (kitchen.data && choices && isComplete(choices)) {
    return (
      <CookingFields
        form={cookingForm}
        formState={formState}
        choices={choices}
        report={kitchen.data}
        isOutdated={kitchen.state === 'server-down' || kitchen.state === 'database-down'}
      />
    );
  }
  return (
    <ChoicesTrouble state={lists.state === 'answered' ? kitchen.state : lists.state} isGroupMissing={choices !== undefined && !isComplete(choices)}>
      {phase.name === 'unknown' && cookingFate.unknownWithoutForm}
    </ChoicesTrouble>
  );
}
