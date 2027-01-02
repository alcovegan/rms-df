import { useEffect, useSyncExternalStore } from 'react';

import { countAddress } from '@/addresses.ts';
import { PageHeading } from '@/components/PageHeading.tsx';
import { usePersonalForm } from '@/forms/personal-forms.ts';
import { isComplete } from '@/stock/ask-stock.ts';
import { ChoicesTrouble } from '@/stock/ChoicesTrouble.tsx';
import { useChoices } from '@/stock/use-choices.ts';
import { isWarehouseGone } from '@/stock/entered-document.ts';
import { useSuggestedWarehouse } from '@/stock/use-suggested-warehouse.ts';
import { KEEPING } from '@/stock/warehouse-uses.ts';
import { openAddress } from '@/use-address.ts';

import { type CountFormState, toShownCount } from './count-form.ts';
import { countFormOf, rememberRecorded } from './count-memory.ts';
import { CountFields } from './CountFields.tsx';
import { quantitiesOf } from './entered-count.ts';
import { countFate, countTexts } from './texts.ts';

/**
 * Blind: until the count is recorded, nothing on this page and nothing that it asks for tells what the books say. What it
 * shows afterwards has an address of its own.
 */
export function CountPage() {
  const countForm = usePersonalForm(countFormOf);
  const formState = useSyncExternalStore(countForm.subscribe, countForm.getState);
  useEffect(() => countForm.open(), [countForm]);
  const { phase } = formState;
  useEffect(() => {
    if (phase.name !== 'recorded') return;
    const { id } = phase.sent.body;
    rememberRecorded(id, toShownCount(phase.sent, phase));
    openAddress(countAddress(id));
  }, [phase]);

  return (
    <>
      <PageHeading explanation={phase.name === 'editing' && countTexts.explanation}>{countTexts.heading}</PageHeading>
      {phase.name !== 'recorded' && <OpenCount formState={formState} />}
    </>
  );
}

/** The form itself, as soon as there is something to choose from. */
function OpenCount({ formState }: { readonly formState: CountFormState }) {
  const countForm = usePersonalForm(countFormOf);
  const { phase } = formState;
  const refusal = phase.name === 'editing' ? phase.refusal : undefined;
  const { state, choices } = useChoices(refusal === 'not_found', KEEPING);
  const { entered } = formState;
  // What was counted in a warehouse that is closed to the person now would be out of sight.
  const isClosed = choices !== undefined && Object.keys(quantitiesOf(entered)).length > 0 && isWarehouseGone(entered.warehouseId, choices.warehouses);
  useSuggestedWarehouse(countForm.suggestWarehouse, isClosed ? undefined : choices);

  if (choices && isComplete(choices)) return <CountFields form={countForm} formState={formState} choices={choices} />;
  return (
    <ChoicesTrouble state={state} isGroupMissing={choices !== undefined}>
      {phase.name === 'unknown' && countFate.unknownWithoutForm}
    </ChoicesTrouble>
  );
}
