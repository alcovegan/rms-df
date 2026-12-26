import { PackageOpen, Store } from 'lucide-react';
import { type KeyboardEvent, useState } from 'react';

import { OPENING_ADDRESS } from '@/addresses.ts';
import { AppLink } from '@/components/AppLink.tsx';
import { ConnectionNotice } from '@/components/ConnectionNotice.tsx';
import { EmptyCard } from '@/components/EmptyCard.tsx';
import { ChoiceField } from '@/components/fields.tsx';
import { LoadingCard } from '@/components/LoadingCard.tsx';
import { Card } from '@/components/ui/card.tsx';
import { ActionBar, MainButton, PhaseNotice } from '@/forms/FormParts.tsx';
import { useChecking } from '@/forms/use-checking.ts';
import { useLeftFields } from '@/forms/use-left-fields.ts';
import { mainButton, secondButton } from '@/lib/button-look.ts';
import { cn } from '@/lib/utils.ts';
import type { Choices } from '@/stock/ask-stock.ts';
import { describePeople } from '@/stock/people.ts';
import { rememberWarehouse } from '@/stock/remembered-warehouse.ts';

import type { SheetItem } from './ask-count.ts';
import type { CountForm, CountFormState } from './count-form.ts';
import { CountRow } from './CountRow.tsx';
import { findCounted, findQuantityMistake, firstPart, MOST_LINES, quantitiesOf } from './entered-count.ts';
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
  const { userId, warehouseId } = entered;
  const { state, items } = useSheet(warehouseId);

  const user = choices.users.find(({ id }) => id === userId);
  const warehouse = choices.warehouses.find(({ id }) => id === warehouseId);
  const quantities = quantitiesOf(entered);
  const sheet = items ?? [];
  const counted = findCounted(entered, sheet);
  const isTooMany = counted.length > MOST_LINES;
  const isWrong = !user || !warehouse || counted.some(({ stockItemId }) => findQuantityMistake(quantities[stockItemId]) !== undefined);

  const isEditing = phase.name === 'editing';
  const send = (some: readonly SheetItem[]): void => {
    if (isEditing && (isWrong || counted.length === 0)) {
      showMistakes();
      return;
    }
    if (isEditing && some.length > MOST_LINES) {
      setToldTooMany(true);
      return;
    }
    forget();
    setToldTooMany(false);
    void form.send({ userName: user?.name ?? '', warehouseName: warehouse?.name ?? '', counted: some, isPart: some.length < counted.length });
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
      <PhaseNotice phase={phase} fate={countFate} refusals={countRefusals} onClear={clear}>
        {isEditing && phase.refusal === 'no_opening_balance' && <OpeningLink className="mt-4 mr-2" />}
      </PhaseNotice>
      {/* While the fate of the count is not known, nobody may change it. */}
      <fieldset ref={fields} disabled={!isEditing} className="flex min-w-0 flex-col gap-3">
        <Card className="grid gap-4 p-4 shadow-card ring-0 sm:p-5 md:grid-cols-2">
          <ChoiceField
            label={texts.user}
            value={userId}
            choices={describePeople(choices.users)}
            placeholder={texts.chooseUser}
            goneText={texts.goneFromList}
            mistake={isChecked && !user ? countMistakes.user : undefined}
            onValue={form.chooseUser}
          />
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
        {warehouseId !== '' && sheet.length === 0 && <NoSheet state={state} items={items} isUnknown={phase.name === 'unknown'} />}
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
          warning={isTold ? texts.tooMany : isChecked && isWrong ? texts.mistakes : isChecked && counted.length === 0 ? texts.nothingCounted : undefined}
        >
          <MainButton phase={phase} name={texts.send} onSend={() => send(counted)} onAnother={form.startAnother} />
          {isTold && (
            <button type="button" onClick={() => send(firstPart(counted))} className={cn(secondButton, 'min-h-14 max-md:grow')}>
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
