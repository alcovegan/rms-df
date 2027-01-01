import { useEffect, useState, useSyncExternalStore } from 'react';

import { PURCHASES_ADDRESS } from '@/addresses.ts';
import { AppLink } from '@/components/AppLink.tsx';
import { PageHeading } from '@/components/PageHeading.tsx';
import { usePersonalForm } from '@/forms/personal-forms.ts';
import { RecordedCard } from '@/forms/RecordedCard.tsx';
import { mainButton, secondButton } from '@/lib/button-look.ts';
import { exactNumberSchema } from '@/lib/exact-number.ts';
import { type Memory, PAUSE_MS, type QuestionView, useQuestion } from '@/lib/use-question.ts';
import { isComplete, type StockItem } from '@/stock/ask-stock.ts';
import { ChoicesTrouble } from '@/stock/ChoicesTrouble.tsx';
import { formatPrice } from '@/stock/format.ts';
import { useChoices } from '@/stock/use-choices.ts';

import { askSuppliers, findPricesInForce, suppliersMemory, type SuppliersReport } from './ask-suppliers.ts';
import { NoSuppliers } from './NoSuppliers.tsx';
import { priceFormOf, type PriceFormState, type SentPrice } from './price-form.ts';
import { PriceFields } from './PriceFields.tsx';
import { describeTerm } from './term.ts';
import { describeNothingToday, priceFate, priceFormTexts as texts } from './texts.ts';

const ask = () => askSuppliers(fetch);
const USUAL_PAUSE_MS = 30_000;
const pause = ({ suppliers }: SuppliersReport) => (suppliers.length > 0 ? USUAL_PAUSE_MS : PAUSE_MS);

export function PricePage() {
  const priceForm = usePersonalForm(priceFormOf);
  const formState = useSyncExternalStore(priceForm.subscribe, priceForm.getState);
  useEffect(() => priceForm.open(), [priceForm]);
  const suppliers = useQuestion(suppliersMemory, ask, pause);
  const { phase } = formState;

  return (
    <>
      <PageHeading explanation={phase.name === 'editing' && texts.explanation}>{texts.heading}</PageHeading>
      {phase.name === 'recorded' ? <RecordedPrice sent={phase.sent} report={suppliers.data} /> : <OpenPrice formState={formState} suppliers={suppliers} />}
    </>
  );
}

interface OpenPriceProps {
  readonly formState: PriceFormState;
  readonly suppliers: QuestionView<SuppliersReport>;
}

/** The form itself, as soon as there is something to choose from. */
function OpenPrice({ formState, suppliers }: OpenPriceProps) {
  const priceForm = usePersonalForm(priceFormOf);
  const { phase } = formState;
  const refusal = phase.name === 'editing' ? phase.refusal : undefined;
  const lists = useChoices(refusal === 'user_unknown' || refusal === 'not_found');
  const { choices } = lists;

  if (suppliers.data && choices && isComplete(choices)) {
    if (suppliers.data.suppliers.length === 0 && suppliers.state === 'answered') return <NoSuppliers />;
    if (suppliers.data.suppliers.length > 0) return <PriceFields form={priceForm} formState={formState} choices={choices} report={suppliers.data} />;
  }
  return (
    <ChoicesTrouble state={lists.state === 'answered' ? suppliers.state : lists.state} isGroupMissing={choices !== undefined && !isComplete(choices)}>
      {phase.name === 'unknown' && priceFate.unknownWithoutForm}
    </ChoicesTrouble>
  );
}

interface RecordedPriceProps {
  readonly sent: SentPrice;
  readonly report: SuppliersReport | undefined;
}

function RecordedPrice({ sent: { body }, report }: RecordedPriceProps) {
  const { startNext } = usePersonalForm(priceFormOf);
  const { choices } = useChoices(false);
  const supplier = report?.suppliers.find(({ id }) => id === body.supplierId);
  const item = choices?.stockItems.find(({ id }) => id === body.stockItemId);
  const price = exactNumberSchema.safeParse(body.price).data;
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
      {report && supplier && item && price && (
        <div className="text-base wrap-anywhere">
          <p>{supplier.name}</p>
          <p className="font-medium">
            {item.name}, <span className="num">{formatPrice(price, item.unit)}</span>
          </p>
          <p>
            {texts.valid} {describeTerm(body, report.today)}
          </p>
          <InForceToday supplierId={supplier.id} item={item} />
        </div>
      )}
    </RecordedCard>
  );
}

/** What can be ordered today, now that the price is recorded. It is often not the new one, so the server is asked once more. */
function InForceToday({ supplierId, item }: { readonly supplierId: string; readonly item: StockItem }) {
  // A memory of its own: what the page knew before is what must not be told here.
  const [memory] = useState<Memory<SuppliersReport>>(() => ({ data: undefined }));
  const { state, data } = useQuestion(memory, ask, pause);
  if (!data) return state === 'loading' && <p className="mt-3">{texts.asking}</p>;
  const [inForce] = findPricesInForce(data, supplierId).filter(({ stockItemId }) => stockItemId === item.id);
  return (
    <p className="mt-3 font-medium text-pretty">
      {inForce ? (
        <>
          {texts.today} <span className="num">{formatPrice(inForce.price, item.unit)}</span> {describeTerm(inForce, data.today)}.
        </>
      ) : (
        describeNothingToday(item.name)
      )}
    </p>
  );
}
