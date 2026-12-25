import { HandCoins } from 'lucide-react';
import { useState } from 'react';

import { ChoiceField, DayField, NumberField } from '@/components/fields.tsx';
import { InfoCard } from '@/components/InfoCard.tsx';
import { Card } from '@/components/ui/card.tsx';
import { ActionBar, MainButton, PhaseNotice } from '@/forms/FormParts.tsx';
import { dayMistakes, priceMistakes, userMistake } from '@/forms/texts.ts';
import { useChecking } from '@/forms/use-checking.ts';
import { useLeftFields } from '@/forms/use-left-fields.ts';
import type { Choices } from '@/stock/ask-stock.ts';
import { findOfferedItems } from '@/stock/entered-document.ts';
import { formatPrice } from '@/stock/format.ts';
import { describePeople } from '@/stock/people.ts';
import { unitNames } from '@/stock/units.ts';

import type { AgreedPrice, SuppliersReport } from './ask-suppliers.ts';
import { findPriceMistakes } from './entered-price.ts';
import type { PriceForm, PriceFormState } from './price-form.ts';
import { describeTerm } from './term.ts';
import { priceFate, priceFormMistakes, priceFormTexts as texts, priceRefusals } from './texts.ts';

interface PriceFieldsProps {
  readonly form: PriceForm;
  readonly formState: PriceFormState;
  readonly choices: Choices;
  readonly report: SuppliersReport;
}

export function PriceFields({ form, formState: { entered, phase }, choices, report: { today, suppliers } }: PriceFieldsProps) {
  const { fields, isChecked, showMistakes, forget } = useChecking();
  const { isLeft, leave } = useLeftFields<'price'>();
  /** Half of a last day looks like none at all, and then the price would have no end. */
  const [isEndIncomplete, setEndIncomplete] = useState(false);

  const goods = findOfferedItems('goods_receipt', choices.stockItems);
  const unit = goods.find(({ id }) => id === entered.stockItemId)?.unit;
  const supplier = suppliers.find(({ id }) => id === entered.supplierId);
  const agreed = supplier?.prices.filter(({ stockItemId }) => stockItemId === entered.stockItemId) ?? [];
  const mistakes = findPriceMistakes(entered, choices, suppliers, today);
  const isWrong = mistakes.count > 0 || isEndIncomplete;
  const isPriceTold = isChecked || (isLeft('price') && entered.price.trim() !== '');

  const findEndMistake = (): string | undefined => {
    if (isEndIncomplete) return dayMistakes.day;
    if (mistakes.validTo === 'beforeFirst') return priceFormMistakes.beforeFirst;
    return isChecked && mistakes.validTo ? dayMistakes[mistakes.validTo] : undefined;
  };
  const send = (): void => {
    if (phase.name !== 'unknown' && isWrong) {
      showMistakes();
      return;
    }
    forget();
    void form.send({ today });
  };
  const clear = (): void => {
    forget();
    form.clear();
  };

  return (
    <>
      <PhaseNotice phase={phase} fate={priceFate} refusals={priceRefusals} onClear={clear} />
      <fieldset ref={fields} disabled={phase.name !== 'editing'} className="flex min-w-0 flex-col gap-3">
        <Card className="grid gap-4 p-4 shadow-card ring-0 sm:p-5 md:grid-cols-2">
          <ChoiceField
            label={texts.user}
            value={entered.userId}
            choices={describePeople(choices.users)}
            placeholder={texts.chooseUser}
            goneText={texts.goneFromList}
            mistake={isChecked && mistakes.isUserMissing ? userMistake : undefined}
            onValue={(userId) => form.choose({ userId })}
          />
          <ChoiceField
            label={texts.supplier}
            value={entered.supplierId}
            choices={suppliers}
            placeholder={texts.chooseSupplier}
            goneText={texts.goneFromList}
            mistake={isChecked && mistakes.isSupplierMissing ? priceFormMistakes.supplier : undefined}
            onValue={(supplierId) => form.choose({ supplierId })}
          />
          <ChoiceField
            label={texts.item}
            value={entered.stockItemId}
            choices={goods}
            placeholder={texts.chooseItem}
            goneText={texts.goneFromList}
            mistake={isChecked && mistakes.isItemMissing ? priceFormMistakes.item : undefined}
            onValue={(stockItemId) => form.choose({ stockItemId })}
          />
          <NumberField
            label={unit ? `${texts.price}, ₽/${unitNames[unit]}` : texts.price}
            value={entered.price}
            mistake={mistakes.price && isPriceTold ? priceMistakes[mistakes.price] : undefined}
            onValue={(price) => form.choose({ price })}
            onLeave={leave('price')}
          />
          <DayField
            label={texts.validFrom}
            value={entered.validFrom ?? today}
            mistake={isChecked && mistakes.validFrom ? dayMistakes[mistakes.validFrom] : undefined}
            onValue={(validFrom) => form.choose({ validFrom })}
          />
          <DayField
            label={texts.validTo}
            hint={texts.noEnd}
            value={entered.validTo}
            mistake={findEndMistake()}
            onValue={(validTo) => {
              setEndIncomplete(false);
              form.choose({ validTo });
            }}
            onLeave={setEndIncomplete}
          />
        </Card>
      </fieldset>
      {supplier && unit && phase.name !== 'unknown' && <AgreedNow agreed={agreed} today={today} />}
      <ActionBar warning={isChecked && isWrong ? texts.mistakes : undefined}>
        <MainButton phase={phase} name={texts.send} asAnother={texts.asAnother} onSend={send} onAnother={form.startAnother} />
      </ActionBar>
    </>
  );
}

/** What is agreed about the item already: today and later. */
function AgreedNow({ agreed, today }: { readonly agreed: readonly AgreedPrice[]; readonly today: string }) {
  const isInForce = agreed.some(({ validFrom }) => validFrom <= today);
  return (
    <InfoCard Icon={HandCoins}>
      {!isInForce && <p>{texts.noPrice}</p>}
      {agreed.map((price) => (
        <p key={price.id}>
          {price.validFrom <= today ? texts.now : texts.later} <span className="num font-medium">{formatPrice(price.price, price.unit)}</span>{' '}
          {describeTerm(price, today)}
          {price.validTo === null && `, ${texts.withoutEnd}`}
        </p>
      ))}
      {isInForce && <p className="mt-1 text-muted-foreground">{texts.replaces}</p>}
    </InfoCard>
  );
}
