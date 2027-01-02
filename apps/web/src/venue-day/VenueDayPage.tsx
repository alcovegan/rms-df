import { ArrowLeft, CalendarX2, ChevronRight, FileQuestionMark } from 'lucide-react';
import { useCallback, useMemo } from 'react';

import { MORNING_ADDRESS, planAddress, shiftAddress, SHIFTS_ADDRESS, venueInAddress } from '@/addresses.ts';
import { AppLink } from '@/components/AppLink.tsx';
import { ConnectionNotice } from '@/components/ConnectionNotice.tsx';
import { EmptyCard } from '@/components/EmptyCard.tsx';
import { LoadingCard } from '@/components/LoadingCard.tsx';
import { mainButton, secondButton } from '@/lib/button-look.ts';
import { decodeId } from '@/lib/decode-id.ts';
import { formatPlainPercent } from '@/lib/format.ts';
import { type Memory, useQuestion } from '@/lib/use-question.ts';
import { cn } from '@/lib/utils.ts';
import { useRights } from '@/session/person-context.ts';
import { countReceipts, formatDay, formatMoney, formatTime } from '@/shifts/format.ts';
import { useAddress } from '@/use-address.ts';

import { askVenueDay, type VenueDay } from './ask-venue-day.ts';
import { DayDishes } from './DayDishes.tsx';
import { DayItems } from './DayItems.tsx';
import { DaySummary } from './DaySummary.tsx';
import { Section } from './Section.tsx';
import { dayTexts as texts, noShiftTexts, unknownDayTexts } from './texts.ts';

export function VenueDayPage() {
  const { venueId, day } = venueInAddress(useAddress()) ?? { venueId: '', day: '' };
  // Another day is another page: nothing of this one may stay.
  return <OneDay key={`${venueId}/${day}`} venueId={decodeId(venueId)} day={decodeId(day)} />;
}

function OneDay({ venueId, day }: { readonly venueId: string; readonly day: string }) {
  const memory = useMemo((): Memory<VenueDay | null> => ({ data: undefined }), []);
  const ask = useCallback(() => askVenueDay(fetch, venueId, day), [venueId, day]);
  const { state, data, now } = useQuestion(memory, ask);
  const { mayForAll } = useRights();
  const isDown = state === 'server-down' || state === 'database-down';

  return (
    <>
      <div className="flex flex-col gap-1 px-2 pb-1">
        {data !== null && (
          <AppLink href={MORNING_ADDRESS} className="-ml-1 flex min-h-11 items-center gap-1.5 self-start px-1 text-[15px] font-medium text-muted-foreground hover:text-foreground">
            <ArrowLeft aria-hidden className="size-4" />
            {texts.toMorning}
          </AppLink>
        )}
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
          <div className="flex min-w-0 flex-col gap-1">
            <h1 className="text-3xl leading-tight font-medium tracking-tight wrap-anywhere">{data?.venue.name ?? texts.venue}</h1>
            {data && (
              <p className="text-[15px] text-muted-foreground">
                {formatDay(data.day, now)}
                {/* Beside a deviation the target stands anyway. */}
                {data.target !== null && data.deviation === null && (
                  <>
                    . {texts.targetOfDay} <span className="num">{formatPlainPercent(data.target)}</span>
                  </>
                )}
              </p>
            )}
          </div>
          {data && mayForAll('group_structure', 'decides') && (
            <AppLink href={planAddress(data.venue.id)} className={cn(secondButton, 'min-h-11 text-[15px]')}>
              {data.target === null ? texts.chooseTarget : texts.changeTarget}
            </AppLink>
          )}
        </div>
      </div>
      <div aria-live="polite" className="empty:hidden">
        {isDown && <ConnectionNotice state={state}>{data && texts.olderData}</ConnectionNotice>}
      </div>
      {data === undefined && !isDown && <LoadingCard text={texts.loading} />}
      {data === null && <UnknownDay />}
      {data && (data.shiftCount === 0 ? <NoShift /> : <Opened day={data} now={now} />)}
    </>
  );
}

function UnknownDay() {
  return (
    <>
      <EmptyCard Icon={FileQuestionMark} heading={unknownDayTexts.heading}>
        {unknownDayTexts.explanation}
      </EmptyCard>
      <AppLink href={MORNING_ADDRESS} className={cn(mainButton, 'sm:self-start')}>
        {texts.toMorning}
      </AppLink>
    </>
  );
}

function NoShift() {
  return (
    <>
      <EmptyCard Icon={CalendarX2} heading={noShiftTexts.heading}>
        {noShiftTexts.explanation}
      </EmptyCard>
      <AppLink href={SHIFTS_ADDRESS} className={cn(mainButton, 'sm:self-start')}>
        {noShiftTexts.openShifts}
      </AppLink>
    </>
  );
}

function Opened({ day, now }: { readonly day: VenueDay; readonly now: Date }) {
  return (
    <>
      <DaySummary day={day} />
      <DayDishes day={day} />
      {day.items.length > 0 && <DayItems day={day} now={now} />}
      <Shifts shifts={day.shifts} />
    </>
  );
}

function Shifts({ shifts }: Pick<VenueDay, 'shifts'>) {
  return (
    <Section heading={texts.shifts}>
      <ul>
        {shifts.map(({ id, number, openedAt, closedAt, receiptCount, total }) => (
          <li key={id} className="not-first:border-t">
            <AppLink href={shiftAddress(id)} className="grid min-h-14 grid-cols-[minmax(0,1fr)_auto_1.25rem] items-center gap-x-3 rounded-2xl px-3 py-3 hover:bg-muted">
              <div className="min-w-0">
                <p className="text-base font-medium">
                  {texts.shiftName} <span className="num">{number}</span>
                </p>
                <p className="text-sm text-muted-foreground">
                  {closedAt === null ? texts.open : `${formatTime(openedAt)}–${formatTime(closedAt)}`}, <span className="num">{countReceipts(receiptCount)}</span>
                </p>
              </div>
              <p className="num text-right text-base font-medium">{formatMoney(total)}</p>
              <ChevronRight aria-hidden className="size-5 text-muted-foreground" />
            </AppLink>
          </li>
        ))}
      </ul>
    </Section>
  );
}
