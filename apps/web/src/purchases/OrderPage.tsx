import { useCallback, useEffect, useSyncExternalStore } from 'react';

import { PURCHASES_ADDRESS } from '@/addresses.ts';
import { AppLink } from '@/components/AppLink.tsx';
import { PageHeading } from '@/components/PageHeading.tsx';
import { usePersonalForm } from '@/forms/personal-forms.ts';
import { RecordedCard } from '@/forms/RecordedCard.tsx';
import { mainButton, secondButton } from '@/lib/button-look.ts';
import { PAUSE_MS, type QuestionView, useQuestion } from '@/lib/use-question.ts';
import { isComplete } from '@/stock/ask-stock.ts';
import { ChoicesTrouble } from '@/stock/ChoicesTrouble.tsx';
import { useChoices } from '@/stock/use-choices.ts';
import { useSuggestedWarehouse } from '@/stock/use-suggested-warehouse.ts';
import { ORDERING } from '@/stock/warehouse-uses.ts';

import { askSuppliers, suppliersMemory, type SuppliersReport } from './ask-suppliers.ts';
import { NoSuppliers } from './NoSuppliers.tsx';
import { orderFormOf, type OrderFormState } from './order-form.ts';
import { OrderFields } from './OrderFields.tsx';
import { arePricesOutdated } from './refused-prices.ts';
import { orderFate, orderFormTexts as texts } from './texts.ts';

const ask = () => askSuppliers(fetch);
/** All prices come every time. The server refuses an order at an outdated one anyway. */
const USUAL_PAUSE_MS = 30_000;

export function OrderPage() {
  const orderForm = usePersonalForm(orderFormOf);
  const formState = useSyncExternalStore(orderForm.subscribe, orderForm.getState);
  useEffect(() => orderForm.open(), [orderForm]);
  // Another one after every refusal because of a price, and then the prices are asked for at once.
  const refusedPrices = orderForm.getRefusedPrices();
  const pause = useCallback(
    (report: SuppliersReport) => (report.suppliers.length === 0 || arePricesOutdated(report, refusedPrices) ? PAUSE_MS : USUAL_PAUSE_MS),
    [refusedPrices],
  );
  const suppliers = useQuestion(suppliersMemory, ask, pause);
  const { phase } = formState;

  return (
    <>
      <PageHeading explanation={phase.name === 'editing' && texts.explanation}>{texts.heading}</PageHeading>
      {phase.name === 'recorded' ? <RecordedOrder /> : <OpenOrder formState={formState} suppliers={suppliers} />}
    </>
  );
}

interface OpenOrderProps {
  readonly formState: OrderFormState;
  readonly suppliers: QuestionView<SuppliersReport>;
}

/** The form itself, as soon as there is something to choose from and somebody to order from. */
function OpenOrder({ formState, suppliers }: OpenOrderProps) {
  const orderForm = usePersonalForm(orderFormOf);
  const { phase } = formState;
  const refusal = phase.name === 'editing' ? phase.refusal : undefined;
  const lists = useChoices(refusal === 'not_found', ORDERING);
  const { choices } = lists;
  useSuggestedWarehouse(orderForm.suggestWarehouse, choices);

  if (suppliers.data && choices && isComplete(choices)) {
    if (suppliers.data.suppliers.length === 0 && suppliers.state === 'answered') return <NoSuppliers />;
    if (suppliers.data.suppliers.length > 0) {
      return <OrderFields form={orderForm} formState={formState} choices={choices} report={suppliers.data} pricesState={suppliers.state} />;
    }
  }
  return (
    <ChoicesTrouble state={lists.state === 'answered' ? suppliers.state : lists.state} isGroupMissing={choices !== undefined && !isComplete(choices)}>
      {phase.name === 'unknown' && orderFate.unknownWithoutForm}
    </ChoicesTrouble>
  );
}

function RecordedOrder() {
  const { startNext } = usePersonalForm(orderFormOf);
  return (
    <RecordedCard
      heading={texts.recorded}
      actions={
        <>
          <AppLink href={PURCHASES_ADDRESS} className={mainButton}>
            {texts.openPurchases}
          </AppLink>
          <button type="button" onClick={startNext} className={secondButton}>
            {texts.next}
          </button>
        </>
      }
    >
      <p className="text-base text-pretty">{texts.notSentToSupplier}</p>
    </RecordedCard>
  );
}
