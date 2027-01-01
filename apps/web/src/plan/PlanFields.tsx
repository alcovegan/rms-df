import { CalendarClock } from 'lucide-react';

import { NumberField } from '@/components/fields.tsx';
import { InfoCard } from '@/components/InfoCard.tsx';
import { Card } from '@/components/ui/card.tsx';
import { ActionBar, MainButton, PhaseNotice } from '@/forms/FormParts.tsx';
import { WhoField } from '@/forms/WhoField.tsx';
import { useChecking } from '@/forms/use-checking.ts';
import { useLeftFields } from '@/forms/use-left-fields.ts';
import { formatCalendarDay, formatPlainPercent } from '@/lib/format.ts';
import { cn } from '@/lib/utils.ts';
import type { MorningVenue } from '@/morning/ask-morning.ts';
import { usePerson } from '@/session/use-session.ts';
import type { Choices } from '@/stock/ask-stock.ts';

import { describeEarlierDays } from './earlier-days.ts';
import { findPlanMistakes } from './entered-plan.ts';
import type { PlanForm, PlanFormState } from './plan-form.ts';
import { percentMistakes, planFate, planRefusals, planTexts as texts } from './texts.ts';

interface PlanFieldsProps {
  readonly form: PlanForm;
  readonly formState: PlanFormState;
  readonly users: Choices['users'];
  readonly venue: MorningVenue;
  /** Yesterday in the venue. */
  readonly yesterday: string;
}

export function PlanFields({ form, formState: { entered, phase }, users, venue, yesterday }: PlanFieldsProps) {
  // TEMPORARY, ticket 18, step C: always somebody. Without a person «Кто» stands beside the percent.
  const person = usePerson();
  const { fields, isChecked, showMistakes, forget } = useChecking();
  const { isLeft, leave } = useLeftFields<'percent'>();
  const mistakes = findPlanMistakes(entered, users);
  const isPercentTold = isChecked || (isLeft('percent') && entered.percent.trim() !== '');

  const send = (): void => {
    if (phase.name !== 'unknown' && mistakes.count > 0) {
      showMistakes();
      return;
    }
    forget();
    void form.send(undefined);
  };
  const clear = (): void => {
    forget();
    form.clear();
  };

  return (
    <>
      <PhaseNotice phase={phase} fate={planFate} refusals={planRefusals} onClear={clear} />
      {/* A percent needs no wide field, so what it means stands beside it. */}
      <div className={cn('flex flex-col gap-3 sm:gap-4', person && 'md:grid md:grid-cols-2')}>
        <fieldset ref={fields} disabled={phase.name !== 'editing'} className="flex min-w-0 flex-col gap-3">
          <Card className={cn('grid gap-4 p-4 shadow-card ring-0 sm:p-5', person ? 'grow' : 'md:grid-cols-2')}>
            <WhoField label={texts.user} value={entered.userId} users={users} isMissing={isChecked && mistakes.isUserMissing} onValue={(userId) => form.choose({ userId })} />
            <NumberField
              label={texts.percent}
              value={entered.percent}
              mistake={mistakes.percent && isPercentTold ? percentMistakes[mistakes.percent] : undefined}
              onValue={(percent) => form.choose({ percent })}
              onLeave={leave('percent')}
            />
          </Card>
        </fieldset>
        <InfoCard Icon={CalendarClock}>
          <div className="flex flex-col gap-1.5">
            <p className="font-medium">
              {venue.target === null ? (
                texts.none
              ) : (
                <>
                  {texts.now} <span className="num">{formatPlainPercent(venue.target)}</span>.
                </>
              )}
            </p>
            <p>
              {texts.since} <span className="num">{formatCalendarDay(yesterday, yesterday)}</span>. {describeEarlierDays(venue)} {texts.mistyped}
            </p>
          </div>
        </InfoCard>
      </div>
      <ActionBar warning={isChecked && mistakes.count > 0 ? texts.mistakes : undefined}>
        <MainButton phase={phase} name={texts.send} asAnother={texts.asAnother} onSend={send} onAnother={form.startAnother} />
      </ActionBar>
    </>
  );
}
