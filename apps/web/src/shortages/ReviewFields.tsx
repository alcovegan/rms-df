import { MOST_REVIEWED_AT_ONCE } from '@rms/domain';
import { CircleCheck, NotebookPen } from 'lucide-react';

import { ChoiceField } from '@/components/fields.tsx';
import { Card } from '@/components/ui/card.tsx';
import { ActionBar, MainButton, PhaseNotice } from '@/forms/FormParts.tsx';
import { useChecking } from '@/forms/use-checking.ts';
import type { Choices } from '@/stock/ask-stock.ts';
import { describePeople } from '@/stock/people.ts';

import type { Shortages } from './ask-shortages.ts';
import { describeChoice, findChosen } from './chosen-shortages.ts';
import type { ReviewForm, ReviewFormState } from './review-form.ts';
import { listTexts as texts, reviewFate, reviewRefusals } from './texts.ts';
import { WarehouseCard } from './WarehouseCard.tsx';

interface ReviewFieldsProps {
  readonly form: ReviewForm;
  readonly formState: ReviewFormState;
  readonly users: Choices['users'];
  readonly shortages: Shortages;
  readonly now: Date;
  /** How many were reviewed right before. Undefined as soon as the person goes on. */
  readonly doneCount: number | undefined;
}

export function ReviewFields({ form, formState: { entered, phase }, users, shortages, now, doneCount }: ReviewFieldsProps) {
  const { fields, isChecked, showMistakes, forget } = useChecking();
  const chosenKeys = entered.chosen.map(({ key }) => key);
  const chosen = findChosen(shortages, chosenKeys);
  const isUserMissing = !users.some(({ id }) => id === entered.userId);
  /** After a recording the next one can be chosen at once. */
  const isEditable = phase.name === 'editing' || phase.name === 'recorded';
  const isTooMany = chosen.length > MOST_REVIEWED_AT_ONCE;

  const findWarning = (): string | undefined => {
    if (!isChecked || !isEditable) return undefined;
    if (chosen.length === 0) return texts.nothingChosen;
    if (isTooMany) return texts.tooMany;
    return isUserMissing ? texts.mistakes : undefined;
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
      <PhaseNotice phase={phase} fate={reviewFate} refusals={reviewRefusals} clear={texts.clear} onClear={clear} />
      {/* While the fate of the review is not known, nobody may change it. */}
      <fieldset ref={fields} disabled={!isEditable} className="flex min-w-0 flex-col gap-3 sm:gap-4">
        <Card className="grid gap-4 p-4 shadow-card ring-0 sm:p-5 md:grid-cols-2 md:items-center md:gap-x-8">
          <p className="flex min-w-0 gap-3 px-1 text-[15px] leading-snug">
            <NotebookPen aria-hidden className="mt-0.5 size-5 shrink-0" />
            <span className="min-w-0">{texts.meaning}</span>
          </p>
          <ChoiceField
            label={texts.user}
            value={entered.userId}
            choices={describePeople(users)}
            placeholder={texts.chooseUser}
            goneText={texts.goneFromList}
            mistake={isChecked && isUserMissing ? texts.userMistake : undefined}
            onValue={form.chooseUser}
          />
        </Card>
        {shortages.warehouses.map((warehouse) => (
          <WarehouseCard key={warehouse.warehouseId} warehouse={warehouse} chosen={chosenKeys} changed={entered.changed} now={now} onChoose={form.setChosen} />
        ))}
      </fieldset>
      <ActionBar summary={<Summary choice={describeChoice(chosen)} doneCount={doneCount} />} warning={findWarning()}>
        <MainButton phase={phase} name={texts.send} asAnother={texts.asAnother} onSend={send} onAnother={form.startAnother} />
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
            {texts.done} <span className="num font-medium">{doneCount}</span>. {texts.inJournal}
          </span>
        </>
      )}
    </p>
  );
}
