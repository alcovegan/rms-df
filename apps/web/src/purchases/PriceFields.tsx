import { CalendarClock, HandCoins } from 'lucide-react';
import { useRef, useState } from 'react';

import { ChoiceField, DayField, NumberField } from '@/components/fields.tsx';
import { InfoCard } from '@/components/InfoCard.tsx';
import { Card } from '@/components/ui/card.tsx';
import { ActionBar, MainButton, PhaseNotice } from '@/forms/FormParts.tsx';
import { dayMistakes, priceMistakes, userMistake } from '@/forms/texts.ts';
import { useChecking } from '@/forms/use-checking.ts';
import { useLeftFields } from '@/forms/use-left-fields.ts';
import type { Choices, StockItem } from '@/stock/ask-stock.ts';
import { findOfferedItems } from '@/stock/entered-document.ts';
import { formatPrice } from '@/stock/format.ts';
import { describePeople } from '@/stock/people.ts';
import { unitNames } from '@/stock/units.ts';

import type { AgreedPrice, SuppliersReport } from './ask-suppliers.ts';
import { findPriceMistakes } from './entered-price.ts';
import { foresee } from './price-consequences.ts';
import type { PriceForm, PriceFormState } from './price-form.ts';
import { describeTerm, formatDay, type Term } from './term.ts';
import { describeGap, describeReplaced, describeStaying, priceFate, priceFormMistakes, priceFormTexts as texts, priceRefusals } from './texts.ts';

interface PriceFieldsProps {
  readonly form: PriceForm;
  readonly formState: PriceFormState;
  readonly choices: Choices;
  readonly report: SuppliersReport;
}

export function PriceFields({ form, formState: { entered, phase }, choices, report: { today, suppliers } }: PriceFieldsProps) {
  const { fields, isChecked, showMistakes, forget } = useChecking();
  const { isLeft, leave } = useLeftFields<'price'>();
  const [isEndIncomplete, setEndIncomplete] = useState(false);
  const endField = useRef<HTMLInputElement>(null);

  const goods = findOfferedItems('goods_receipt', choices.stockItems);
  const item = goods.find(({ id }) => id === entered.stockItemId);
  const unit = item?.unit;
  const supplier = suppliers.find(({ id }) => id === entered.supplierId);
  const agreed = supplier?.prices.filter(({ stockItemId }) => stockItemId === entered.stockItemId) ?? [];
  const mistakes = findPriceMistakes(entered, choices, suppliers, today, isEndIncomplete);
  const isWrong = mistakes.count > 0;
  const areDaysRight = !mistakes.validFrom && !mistakes.validTo;
  const isPriceTold = isChecked || (isLeft('price') && entered.price.trim() !== '');

  const findEndMistake = (): string | undefined => {
    if (mistakes.validTo === 'beforeFirst') return priceFormMistakes.beforeFirst;
    return (isChecked || isEndIncomplete) && mistakes.validTo ? dayMistakes[mistakes.validTo] : undefined;
  };
  const send = (): void => {
    // Half a day looks like none, and the field tells of it only after this press: the price would have no end.
    const isHalfDay = endField.current?.validity.badInput === true;
    if (isHalfDay) setEndIncomplete(true);
    if (phase.name !== 'unknown' && (isWrong || isHalfDay)) {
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
            ref={endField}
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
      {supplier && item && phase.name !== 'unknown' && (
        <>
          <AgreedNow agreed={agreed} today={today} />
          {areDaysRight && (
            <Foreseen item={item} agreed={agreed} next={{ validFrom: entered.validFrom ?? today, validTo: entered.validTo || null }} today={today} />
          )}
        </>
      )}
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
    </InfoCard>
  );
}

/** «200 ₽/л» in a sentence. */
const PRICE = /([\d,\u00A0]+₽\/[а-яё]+)/;

interface ForeseenProps {
  readonly item: StockItem;
  readonly agreed: readonly AgreedPrice[];
  readonly next: Term;
  readonly today: string;
}

/** What the days of the new price mean, before it is recorded: nobody has to know the rule. */
function Foreseen({ item: { name, unit }, agreed, next, today }: ForeseenProps) {
  const { replaced, stays, gap } = foresee(agreed, next, today);
  const day = (one: string) => formatDay(one, today);
  const sentences = [
    ...(stays ? [describeStaying(name, day(stays.validFrom), formatPrice(stays.price, unit))] : []),
    ...(replaced ? [describeReplaced(day(next.validFrom), formatPrice(replaced.price, unit))] : []),
    ...(gap && next.validTo !== null
      ? [
          describeGap({
            item: name,
            lastDay: day(next.validTo),
            from: day(gap.from),
            until: gap.until && day(gap.until),
            earlier: gap.earlier && formatPrice(gap.earlier.price, unit),
          }),
        ]
      : []),
  ];
  if (sentences.length === 0) return undefined;
  return (
    <InfoCard Icon={CalendarClock}>
      <div className="flex flex-col gap-1.5">
        {sentences.map((sentence) => (
          <p key={sentence}>
            {/* A price is not broken between two lines. */}
            {sentence.split(PRICE).map((part, place) => (place % 2 === 1 ? <span key={place} className="num">{part}</span> : part))}
          </p>
        ))}
      </div>
    </InfoCard>
  );
}
