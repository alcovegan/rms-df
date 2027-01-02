import { MOST_REVIEWED_AT_ONCE } from '@rms/domain';
import { CircleCheck } from 'lucide-react';

import { Card } from '@/components/ui/card.tsx';
import { ActionBar, MainButton, PhaseNotice } from '@/forms/FormParts.tsx';
import { useChecking } from '@/forms/use-checking.ts';
import { useRights } from '@/session/person-context.ts';

import type { ReviewForm, ReviewFormState, SeenFacts } from './review-form.ts';
import type { AskedList, ReviewedThings, ReviewedWarehouse } from './reviewed-things.ts';
import { reviewFate, reviewTexts } from './texts.ts';
import { WarehouseCard } from './WarehouseCard.tsx';

interface ReviewFieldsProps<List extends AskedList, One, Seen extends SeenFacts, Body extends { readonly id: string }> {
  readonly things: ReviewedThings<List, One, Seen, Body>;
  readonly form: ReviewForm<One, Seen, Body>;
  readonly formState: ReviewFormState<Seen, Body>;
  readonly warehouses: readonly ReviewedWarehouse<One>[];
  readonly now: Date;
  /** How many were reviewed right before. Undefined as soon as the person goes on. */
  readonly doneCount: number | undefined;
}

const NOTHING: ReadonlySet<string> = new Set();

export function ReviewFields<List extends AskedList, One, Seen extends SeenFacts, Body extends { readonly id: string }>({
  things: { reviewedIn, keyOf, describeChoice, describeMeaning, Row, texts },
  form,
  formState: { entered, phase },
  warehouses,
  now,
  doneCount,
}: ReviewFieldsProps<List, One, Seen, Body>) {
  const { may } = useRights();
  const { fields, isChecked, showMistakes, forget } = useChecking();
  const chosenKeys = new Set(entered.chosen.map(({ key }) => key));
  /** What stands in the other warehouses can only be looked at. */
  const isOwn = ({ venueId }: ReviewedWarehouse<One>): boolean => may(reviewedIn, 'decides', venueId);
  const chosen = warehouses.filter(isOwn).flatMap(({ items }) => items.filter((one) => chosenKeys.has(keyOf(one))));
  /** After a recording the next one can be chosen at once. */
  const isEditable = phase.name === 'editing' || phase.name === 'recorded';
  const isTooMany = chosen.length > MOST_REVIEWED_AT_ONCE;

  const findWarning = (): string | undefined => {
    if (!isChecked || !isEditable) return undefined;
    if (chosen.length === 0) return texts.nothingChosen;
    return isTooMany ? texts.tooMany : undefined;
  };
  const send = (): void => {
    if (phase.name !== 'unknown' && (chosen.length === 0 || isTooMany)) {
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

  const shownWarehouses = warehouses.map((warehouse) => {
    const onChoose = isOwn(warehouse) ? form.setChosen : undefined;
    return (
      <WarehouseCard key={warehouse.warehouseId} warehouse={warehouse} keyOf={keyOf} Row={Row} chosen={onChoose ? chosenKeys : NOTHING} changed={onChoose ? entered.changed : []} now={now} onChoose={onChoose} />
    );
  });
  const mayReview = may(reviewedIn, 'decides');
  // A review that is still on its way is settled on any of these pages, also where nothing can be chosen.
  const isOnlyShown = isEditable && warehouses.length > 0 && !warehouses.some(isOwn);
  if (!mayReview || isOnlyShown) {
    // Something of before, when they still were allowed to, may wait here for an answer that it will not get any more.
    const isLeft = !mayReview && (phase.name === 'unknown' || (phase.name === 'editing' && phase.refusal === 'not_allowed'));
    return (
      <>
        {isLeft && <PhaseNotice phase={{ name: phase.name, refusal: 'not_allowed' }} fate={reviewFate} refusals={texts.refusals} clear={reviewTexts.clear} onClear={clear} />}
        {shownWarehouses}
      </>
    );
  }
  return (
    <>
      <PhaseNotice phase={phase} fate={reviewFate} refusals={texts.refusals} clear={reviewTexts.clear} onClear={clear} />
      {/* While the fate of the review is not known, nobody may change it. */}
      <fieldset ref={fields} disabled={!isEditable} className="flex min-w-0 flex-col gap-3 sm:gap-4">
        <Card className="p-4 shadow-card ring-0 sm:p-5">
          <p className="px-1 text-[15px] leading-snug">{describeMeaning?.(may, warehouses.filter(isOwn)) ?? texts.meaning}</p>
        </Card>
        {shownWarehouses}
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
