import { PackageOpen, Store } from 'lucide-react';
import { type KeyboardEvent, useState } from 'react';

import { OPENING_ADDRESS } from '@/addresses.ts';
import { AppLink } from '@/components/AppLink.tsx';
import { ConnectionNotice } from '@/components/ConnectionNotice.tsx';
import { EmptyCard } from '@/components/EmptyCard.tsx';
import { ChoiceField } from '@/components/fields.tsx';
import { LoadingCard } from '@/components/LoadingCard.tsx';
import { Card } from '@/components/ui/card.tsx';
import { fieldGrids } from '@/forms/field-grid.ts';
import { ActionBar, MainButton, PhaseNotice } from '@/forms/FormParts.tsx';
import { useChecking } from '@/forms/use-checking.ts';
import { useLeftFields } from '@/forms/use-left-fields.ts';
import { mainButton, secondButton } from '@/lib/button-look.ts';
import { cn } from '@/lib/utils.ts';
import { usePerson } from '@/session/person-context.ts';
import type { Choices } from '@/stock/ask-stock.ts';
import { isWarehouseGone } from '@/stock/entered-document.ts';
import { rememberWarehouse } from '@/stock/remembered-warehouse.ts';

import type { CountForm, CountFormState } from './count-form.ts';
import { CountRow } from './CountRow.tsx';
import { findCounted, findQuantityMistake, firstPart, hasMistakes, quantitiesOf } from './entered-count.ts';
import { countFate, countMistakes, countRefusals, countTexts as texts, emptySheetText, goneWarehouseText } from './texts.ts';
import { type SheetView, useSheet } from './use-sheet.ts';

interface CountFieldsProps {
  readonly form: CountForm;
  readonly formState: CountFormState;
  readonly choices: Choices;
}

export function CountFields({ form, formState: { entered, phase }, choices }: CountFieldsProps) {
  const { fields, isChecked, showMistakes, forget } = useChecking();
  const { isLeft, leave } = useLeftFields<string>();
  /** Somebody has pressed the button with more quantities than go at once. */
  const [isToldTooMany, setToldTooMany] = useState(false);
  const { warehouseId } = entered;
  const person = usePerson();
  const { state, items } = useSheet(warehouseId);

  const warehouse = choices.warehouses.find(({ id }) => id === warehouseId);
  const quantities = quantitiesOf(entered);
  // A list that is closed to the person is not given any more, but what they have counted keeps its names.
  const sheet = items ?? (items === null ? choices.stockItems.flatMap(({ id, ...item }) => (quantities[id] === undefined ? [] : [{ ...item, stockItemId: id }])) : []);
  const counted = findCounted(entered, sheet);
  /** What goes at once. */
  const part = firstPart(counted);
  const isTooMany = part.length < counted.length;
  const isWrong = !warehouse || hasMistakes(entered, part);

  const isEditing = phase.name === 'editing';
  const sendPart = (): void => {
    if (isEditing && (isWrong || part.length === 0)) {
      showMistakes();
      return;
    }
    forget();
    setToldTooMany(false);
    void form.send({ userName: person.name, warehouseName: warehouse?.name ?? '', counted: part, isPart: isTooMany });
  };
  const send = (): void => {
    if (!isEditing || !isTooMany) {
      sendPart();
      return;
    }
    // Nothing but a press on the button that says how many goes on from here.
    forget();
    setToldTooMany(true);
  };
  const clear = (): void => {
    forget();
    setToldTooMany(false);
    form.clear();
  };
  const chooseWarehouse = (id: string): void => {
    forget();
    setToldTooMany(false);
    rememberWarehouse(id);
    form.chooseWarehouse(id);
  };
  const isTold = isToldTooMany && isTooMany && isEditing;

  return (
    <>
      <PhaseNotice phase={phase} fate={countFate} refusals={countRefusals} onClear={clear} isPlaceClosed={Object.keys(quantities).length > 0 && isWarehouseGone(warehouseId, choices.warehouses)}>
        {isEditing && phase.refusal === 'no_opening_balance' && <OpeningLink className="mt-4 mr-2" />}
      </PhaseNotice>
      {/* While the fate of the count is not known, nobody may change it. */}
      <fieldset ref={fields} disabled={!isEditing} className="flex min-w-0 flex-col gap-3">
        <Card className={cn('grid gap-4 p-4 shadow-card ring-0 sm:p-5', fieldGrids.one)}>
          <ChoiceField
            label={texts.warehouse}
            value={warehouseId}
            choices={choices.warehouses}
            placeholder={texts.chooseWarehouse}
            goneText={texts.goneFromList}
            mistake={isChecked && !warehouse ? countMistakes.warehouse : undefined}
            onValue={chooseWarehouse}
          />
        </Card>
        {warehouseId !== '' && !items?.length && <NoSheet state={state} items={items} isUnknown={phase.name === 'unknown'} />}
        {sheet.length > 0 && (
          <>
            <Card className="gap-3 p-4 shadow-card ring-0 sm:p-5">
              <p className="px-1 text-[15px] leading-snug text-pretty text-muted-foreground">{texts.emptyField}</p>
              <ul className="grid items-start gap-x-10 gap-y-2 md:grid-cols-2">
                {sheet.map((item) => {
                  const { stockItemId } = item;
                  const quantity = quantities[stockItemId];
                  return (
                    <CountRow
                      key={stockItemId}
                      item={item}
                      quantity={quantity ?? ''}
                      mistake={isChecked || isLeft(stockItemId) ? findQuantityMistake(quantity) : undefined}
                      onQuantity={(text) => form.changeQuantity(stockItemId, text)}
                      onLeave={leave(stockItemId)}
                      onKeyDown={goToNextField}
                    />
                  );
                })}
              </ul>
            </Card>
            <Card className="gap-3 p-4 text-[15px] leading-snug shadow-card ring-0 sm:flex-row sm:items-center sm:justify-between sm:p-5">
              <p className="min-w-0 px-1 text-pretty">{texts.notInList}</p>
              <OpeningLink className="shrink-0" />
            </Card>
          </>
        )}
      </fieldset>
      {sheet.length > 0 && (
        <ActionBar
          summary={<Progress counted={counted.length} all={sheet.length} />}
          warning={isChecked && isWrong ? texts.mistakes : isTold ? texts.tooMany : isChecked && part.length === 0 ? texts.nothingCounted : undefined}
        >
          <MainButton phase={phase} name={texts.send} onSend={send} onAnother={form.startAnother} />
          {isTold && (
            <button type="button" onClick={sendPart} className={cn(secondButton, 'min-h-14 max-md:grow')}>
              {texts.sendPart}
            </button>
          )}
        </ActionBar>
      )}
    </>
  );
}

/** The key of the phone says «next». After the last field only its keyboard goes away: nothing is recorded by accident. */
function goToNextField(event: KeyboardEvent<HTMLInputElement>): void {
  if (event.key !== 'Enter') return;
  event.preventDefault();
  const { currentTarget: field } = event;
  const all = [...(field.closest('ul')?.querySelectorAll('input') ?? [])];
  const next = all[all.indexOf(field) + 1];
  if (!next) {
    field.blur();
    return;
  }
  next.focus({ preventScroll: true });
  // The browser itself would leave it under the bar at the lower edge.
  next.scrollIntoView({ block: 'center' });
}

function Progress({ counted, all }: { readonly counted: number; readonly all: number }) {
  return (
    <p aria-live="polite" className="px-1 text-[15px] md:mr-auto">
      {texts.progress}{' '}
      <span className="num font-medium">
        {counted} {texts.of} {all}
      </span>
    </p>
  );
}

/** Goods get onto the sheet with their first document. The form begins with the warehouse of this count. */
function OpeningLink({ className }: { readonly className?: string }) {
  return (
    <AppLink href={OPENING_ADDRESS} className={cn(secondButton, className)}>
      {texts.enterOpening}
    </AppLink>
  );
}

/** Instead of the list: it is on its way, or there is nothing in it. */
function NoSheet({ state, items, isUnknown }: SheetView & { readonly isUnknown: boolean }) {
  if (items === null) {
    return (
      <EmptyCard Icon={Store} heading={goneWarehouseText.heading}>
        {goneWarehouseText.explanation}
      </EmptyCard>
    );
  }
  if (items) {
    return (
      <>
        <EmptyCard Icon={PackageOpen} heading={emptySheetText.heading}>
          {emptySheetText.explanation}
        </EmptyCard>
        <AppLink href={OPENING_ADDRESS} className={cn(mainButton, 'sm:self-center')}>
          {texts.enterOpening}
        </AppLink>
      </>
    );
  }
  if (state === 'server-down' || state === 'database-down') {
    return (
      <div aria-live="polite">
        <ConnectionNotice state={state}>{isUnknown && countFate.unknownWithoutForm}</ConnectionNotice>
      </div>
    );
  }
  return <LoadingCard text={texts.loading} />;
}
