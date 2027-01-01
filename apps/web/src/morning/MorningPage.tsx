import { CircleHelp } from 'lucide-react';

import { ConnectionNotice } from '@/components/ConnectionNotice.tsx';
import { InfoCard } from '@/components/InfoCard.tsx';
import { LoadingCard } from '@/components/LoadingCard.tsx';
import { PageHeading } from '@/components/PageHeading.tsx';
import { formatCalendarDay, formatMoment, formatMoney } from '@/lib/format.ts';
import { type QuestionView, useQuestion } from '@/lib/use-question.ts';
import { TillNotice } from '@/shifts/TillNotice.tsx';
import { NoGroup } from '@/stock/NoGroup.tsx';

import { askMorning, type Morning, morningMemory, pauseOfMorning } from './ask-morning.ts';
import { BrightCard } from './BrightCard.tsx';
import { hasValues } from './DailyChart.tsx';
import { FoodCostCard } from './FoodCostCard.tsx';
import { OpenMatters } from './OpenMatters.tsx';
import { divisionsOf, type ShownMorning } from './parts.ts';
import { RevenueCard } from './RevenueCard.tsx';
import { morningTexts as texts, tillTexts, venuesTexts } from './texts.ts';
import { VenuesCard } from './VenuesCard.tsx';

const ask = () => askMorning(fetch);

/** One answer for the whole group and for all of its parts. */
export function useMorning(): QuestionView<Morning> {
  return useQuestion(morningMemory, ask, pauseOfMorning);
}

/** «31 декабря», in one piece. */
export function formatMorningDay(day: string): string {
  return formatCalendarDay(day, day).replace(' ', '\u00A0');
}

/** The first page of the day: how much money was lost yesterday, and where. */
export function MorningPage() {
  const view = useMorning();
  return (
    <>
      <PageHeading>{view.data ? `${texts.yesterday}, ${formatMorningDay(view.data.day)}` : texts.heading}</PageHeading>
      <MorningContent {...view} />
    </>
  );
}

/** Everything below the heading, of the whole group or of a part of it. */
export function MorningContent({ state, data: morning, now }: QuestionView<ShownMorning>) {
  const isDown = state === 'server-down' || state === 'database-down';
  return (
    <>
      <div aria-live="polite" className="flex flex-col gap-3 empty:hidden sm:gap-4">
        {isDown && <ConnectionNotice state={state}>{morning && texts.olderData}</ConnectionNotice>}
        {morning && !isDown && <TillTrouble morning={morning} now={now} />}
      </div>
      {!morning && !isDown && <LoadingCard text={texts.loading} />}
      {morning && (morning.venues.length === 0 ? <NoGroup /> : <Yesterday morning={morning} now={now} />)}
    </>
  );
}

/** The exchange has stopped: what the till has sold since then is not here. */
function TillTrouble({ morning: { exchange }, now }: { readonly morning: Morning; readonly now: Date }) {
  const { lastSuccessAt } = exchange;
  return (
    <TillNotice exchange={exchange} now={now}>
      {lastSuccessAt === null ? tillTexts.neverAnswered : `${tillTexts.lastAnswer} ${formatMoment(lastSuccessAt, now)}, ${tillTexts.incomplete}`}
    </TillNotice>
  );
}

function Yesterday({ morning, now }: { readonly morning: ShownMorning; readonly now: Date }) {
  const { group, venues, day, days, unassigned, part } = morning;
  // Before the very first shift both cards would only repeat what the bright one says.
  const hasFigures = group.shiftCount > 0 || hasValues('revenue', days);
  return (
    <>
      <BrightCard morning={morning} now={now} />
      {hasFigures && (
        <div className="grid gap-3 sm:gap-4 md:grid-cols-2">
          <FoodCostCard morning={morning} now={now} />
          <RevenueCard morning={morning} now={now} />
        </div>
      )}
      <OpenMatters part={part} />
      <VenuesCard venues={venues} divisions={part ? [] : divisionsOf(morning)} day={day} hasLostSales={group.shiftCount === 0 && unassigned.shiftCount > 0} />
      {/* Without any other sale the bright card says it. They are no matter of a single part. */}
      {!part && group.shiftCount > 0 && unassigned.shiftCount > 0 && unassigned.revenue !== null && (
        <InfoCard Icon={CircleHelp}>
          <span className="num font-medium">{formatMoney(unassigned.revenue)}</span> {venuesTexts.unassignedYesterday} {venuesTexts.unassigned}
        </InfoCard>
      )}
    </>
  );
}
