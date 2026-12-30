import { MOST_REVIEWED_AT_ONCE } from '@rms/domain';
import { CircleCheck } from 'lucide-react';

import { ChoiceField } from '@/components/fields.tsx';
import { Card } from '@/components/ui/card.tsx';
import { ActionBar, MainButton, PhaseNotice } from '@/forms/FormParts.tsx';
import { useChecking } from '@/forms/use-checking.ts';
import type { Choices } from '@/stock/ask-stock.ts';
import { describePeople } from '@/stock/people.ts';

import type { ReviewFormState, SeenFacts } from './review-form.ts';
import type { AskedList, ReviewedThings, ReviewedWarehouse } from './reviewed-things.ts';
import { reviewFate, reviewTexts } from './texts.ts';
import { WarehouseCard } from './WarehouseCard.tsx';

interface ReviewFieldsProps<List extends AskedList, One, Seen extends SeenFacts, Body extends { readonly id: string }> {
  readonly things: ReviewedThings<List, One, Seen, Body>;
  readonly formState: ReviewFormState<Seen, Body>;
  readonly users: Choices['users'];
  readonly warehouses: readonly ReviewedWarehouse<One>[];
  readonly now: Date;
  /** How many were reviewed right before. Undefined as soon as the person goes on. */
  readonly doneCount: number | undefined;
}

export function ReviewFields<List extends AskedList, One, Seen extends SeenFacts, Body extends { readonly id: string }>({
  things: { form, keyOf, describeChoice, Row, texts },
  formState: { entered, phase },
  users,
  warehouses,
  now,
  doneCount,
}: ReviewFieldsProps<List, One, Seen, Body>) {
  const { fields, isChecked, showMistakes, forget } = useChecking();
  const chosenKeys = new Set(entered.chosen.map(({ key }) => key));
  const chosen = warehouses.flatMap(({ items }) => items.filter((one) => chosenKeys.has(keyOf(one))));
  const isUserMissing = !users.some(({ id }) => id === entered.userId);
  /** After a recording the next one can be chosen at once. */
  const isEditable = phase.name === 'editing' || phase.name === 'recorded';
  const isTooMany = chosen.length > MOST_REVIEWED_AT_ONCE;

  const findWarning = (): string | undefined => {
    if (!isChecked || !isEditable) return undefined;
    if (chosen.length === 0) return texts.nothingChosen;
    if (isTooMany) return texts.tooMany;
    return isUserMissing ? reviewTexts.mistakes : undefined;
  };
  const send = (): void => {
    if (phase.name !== 'unknown' && (isUserMissing || chosen.length === 0 || isTooMany)) {
      showMistakes();
      return;
    }
    forget();
    void form.send(chosen);
  };
  const clear = (): void => {
    forget();
    form.clear();
  };

  return (
    <>
      <PhaseNotice phase={phase} fate={reviewFate} refusals={texts.refusals} clear={reviewTexts.clear} onClear={clear} />
      {/* While the fate of the review is not known, nobody may change it. */}
      <fieldset ref={fields} disabled={!isEditable} className="flex min-w-0 flex-col gap-3 sm:gap-4">
        <Card className="grid gap-4 p-4 shadow-card ring-0 sm:p-5 md:grid-cols-2 md:items-center md:gap-x-8">
          <p className="px-1 text-[15px] leading-snug">{texts.meaning}</p>
          <ChoiceField
            label={reviewTexts.user}
            value={entered.userId}
            choices={describePeople(users)}
            placeholder={reviewTexts.chooseUser}
            goneText={reviewTexts.goneFromList}
            mistake={isChecked && isUserMissing ? reviewTexts.userMistake : undefined}
            onValue={form.chooseUser}
          />
        </Card>
        {warehouses.map((warehouse) => (
          <WarehouseCard key={warehouse.warehouseId} warehouse={warehouse} keyOf={keyOf} Row={Row} chosen={chosenKeys} changed={entered.changed} now={now} onChoose={form.setChosen} />
        ))}
      </fieldset>
      <ActionBar summary={<Summary choice={describeChoice(chosen)} doneCount={doneCount} />} warning={findWarning()}>
        <MainButton phase={phase} name={reviewTexts.send} asAnother={reviewTexts.asAnother} onSend={send} onAnother={form.startAnother} />
      </ActionBar>
    </>
  );
}

/** Beside the button, where the thumb is: what goes with it, or what has just been done. */
function Summary({ choice, doneCount }: { readonly choice: string | undefined; readonly doneCount: number | undefined }) {
  return (
    <p aria-live="polite" className="flex items-start gap-2 px-1 text-[15px] leading-snug empty:hidden max-md:w-full md:mr-auto">
      {choice !== undefined && <span className="font-medium tabular-nums">{choice}</span>}
      {choice === undefined && doneCount !== undefined && (
        <>
          <CircleCheck aria-hidden className="mt-0.5 size-4 shrink-0" />
          <span>
            {reviewTexts.done} <span className="num font-medium">{doneCount}</span>. {reviewTexts.inJournal}
          </span>
        </>
      )}
    </p>
  );
}
