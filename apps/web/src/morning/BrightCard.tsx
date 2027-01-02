import { ArrowRight } from 'lucide-react';
import type { ReactNode } from 'react';

import { MORNING_ADDRESS, planAddress, SHIFTS_ADDRESS, venueDayAddress } from '@/addresses.ts';
import { AppLink } from '@/components/AppLink.tsx';
import { Card } from '@/components/ui/card.tsx';
import { mainButton } from '@/lib/button-look.ts';
import { formatCalculatedMoney } from '@/lib/format.ts';
import { formatSignedMoney } from '@/lib/signed-format.ts';
import { cn } from '@/lib/utils.ts';
import type { Shift } from '@/shifts/ask-shifts.ts';
import { countReceipts, formatMoney } from '@/shifts/format.ts';
import { useShifts } from '@/shifts/use-shifts.ts';
import { useOpening, useOpens } from '@/use-opens.ts';
import { whoDoesIt } from '@/who-does-it.ts';

import type { MorningVenue } from './ask-morning.ts';
import { BigNumber } from './BigNumber.tsx';
import { DailyChart, hasValues } from './DailyChart.tsx';
import { type ComparedView, describeOverspend, mainCauses, type OverspendView } from './describe-overspend.ts';
import { withoutSign } from './numbers.ts';
import { explainUnknownCosts } from './explain-costs.ts';
import type { ShownMorning } from './parts.ts';
import { ReasonList } from './ReasonList.tsx';
import { brightTexts as texts } from './texts.ts';

const CHART_HEIGHT = 208;

/** How much was overspent yesterday, where and why. If nobody can tell that, what is missing. */
export function BrightCard({ morning, now }: { readonly morning: ShownMorning; readonly now: Date }) {
  const view = describeOverspend(morning);
  return (
    <Card className="gap-0 bg-hero p-5 text-base leading-snug text-hero-foreground ring-0 sm:p-8">
      <Answer view={view} day={morning.day} isPart={morning.part !== undefined} venues={morning.venues} />
      {hasValues('overspend', morning.days) && (
        <div className="mt-7">
          <DailyChart kind="overspend" days={morning.days} height={CHART_HEIGHT} now={now} />
        </div>
      )}
    </Card>
  );
}

function idsOf(venues: readonly MorningVenue[]): string[] {
  return venues.map(({ id }) => id);
}

interface AnswerProps {
  readonly view: OverspendView;
  readonly day: string;
  readonly isPart: boolean;
  readonly venues: readonly MorningVenue[];
}

function Answer({ view, day, isPart, venues }: AnswerProps) {
  const openingOf = useOpening();
  switch (view.kind) {
    case 'compared':
      return <Compared view={view} day={day} />;
    case 'no_shift':
      return isPart || openingOf(SHIFTS_ADDRESS, idsOf(venues)) !== 'open' ? <NoShift venueIds={idsOf(venues)} /> : <NoShiftInGroup day={day} />;
    case 'no_till':
      return <Missing heading={texts.noTill}>{texts.noTillAdvice}</Missing>;
    case 'unassigned':
      return (
        <Missing heading={texts.unassigned}>
          {texts.unassignedSum} <span className="num font-medium">{formatMoney(view.revenue)}</span>. {texts.unassignedAdvice}
        </Missing>
      );
    case 'maybe_unassigned':
      return (
        <Missing
          heading={texts.maybeUnassigned}
          action={
            <AppLink href={MORNING_ADDRESS} className={mainButton}>
              {texts.openWhole}
            </AppLink>
          }
        >
          {texts.maybeUnassignedAdvice}
        </Missing>
      );
    case 'calculating':
      return (
        <Missing heading={texts.calculating}>
          {view.waitsFor.length === 0 ? (
            texts.calculatingOne
          ) : (
            <>
              <span className="wrap-anywhere">
                {texts.waitsFor} {view.waitsFor.join(', ')}.
              </span>{' '}
              {texts.waitsForMany}
            </>
          )}
        </Missing>
      );
    case 'unknown_cost':
      return (
        <Missing heading={texts.unknownCost}>
          <ReasonList reasons={explainUnknownCosts(view.unknownCosts, openingOf, venues)} />
        </Missing>
      );
    case 'no_target':
      return <NoTarget venues={view.venues} />;
  }
}

/** In the place of the sum. */
function Missing({ heading, children, action }: { readonly heading: string; readonly children: ReactNode; readonly action?: ReactNode }) {
  return (
    <div className="flex flex-col gap-3">
      <h2 className="text-2xl leading-tight font-medium tracking-tight sm:text-3xl">{heading}</h2>
      <div className="text-[17px]">{children}</div>
      {action && <div className="mt-2 flex flex-wrap gap-2">{action}</div>}
    </div>
  );
}

function Compared({ view, day }: { readonly view: ComparedView; readonly day: string }) {
  const { overspend, sign, worst, look, isIncomplete, leftOut } = view;
  return (
    <>
      <p className="text-[17px] font-medium tracking-tight">{sign > 0 ? texts.overspent : texts.saved}</p>
      {sign < 0 && <p className="mt-2 text-[17px]">{texts.lessThanPlanned}</p>}
      {sign === 0 ? <p className="mt-3 text-4xl font-medium tracking-tight">{texts.asPlanned}</p> : (
        <div className={sign > 0 ? 'mt-3' : 'mt-1'}>
          <BigNumber size="large">{formatCalculatedMoney(withoutSign(overspend))}</BigNumber>
        </div>
      )}
      <div className="mt-4 flex flex-wrap items-end justify-between gap-x-8 gap-y-4 text-[17px]">
        <div className="flex min-w-0 flex-1 basis-72 flex-col gap-1.5">
          {worst && <Worst venue={worst} view={view} />}
          {isIncomplete && <p>{texts.onlyKnown}</p>}
          {leftOut.length > 0 && (
            <p className="wrap-anywhere">
              {texts.leftOut} {leftOut.join(', ')}. {texts.whyLeftOut}
            </p>
          )}
        </div>
        {look && (
          <AppLink href={venueDayAddress(look.id, day)} className={mainButton}>
            {texts.look}
            <ArrowRight aria-hidden className="size-[18px]" />
          </AppLink>
        )}
      </div>
    </>
  );
}

function Worst({ venue, view: { sign, isAmongOthers, isOneOfGroup } }: { readonly venue: MorningVenue; readonly view: ComparedView }) {
  const causes = mainCauses(venue);
  return (
    <>
      {isOneOfGroup && !isAmongOthers && (
        <p className="wrap-anywhere">
          {texts.where} {venue.name}
        </p>
      )}
      {isAmongOthers && venue.overspend !== null && (
        <p className="wrap-anywhere">
          {sign > 0 ? texts.most : texts.stillOverspent} {venue.name}: <span className="num font-medium">{formatCalculatedMoney(venue.overspend)}</span>
        </p>
      )}
      {causes.length > 0 && (
        <p className="wrap-anywhere">
          {causes.length === 1 ? texts.dearerOne : texts.dearerMany}{' '}
          {causes.map(({ stockItemId, name, contribution }, index) => (
            <span key={stockItemId}>
              {index > 0 && '; '}
              {name}, <span className="num font-medium">{formatSignedMoney(contribution)}</span>
            </span>
          ))}{' '}
          {texts.toCost}
        </p>
      )}
    </>
  );
}

/** Maybe the first shift has only just begun. The page of the shifts knows, but not in which venue: a part does not ask it. */
function NoShiftInGroup({ day }: { readonly day: string }) {
  const { data: report } = useShifts();
  return <NoShift today={report?.shifts.find(({ accountingDay }) => accountingDay !== null && accountingDay > day)} />;
}

interface NoShiftProps {
  /** It is about these. Undefined: the page of the shifts is known to be open. */
  readonly venueIds?: readonly string[];
  readonly today?: Shift | undefined;
}

function NoShift({ venueIds, today }: NoShiftProps) {
  const isOpen = useOpens()(SHIFTS_ADDRESS, venueIds);
  return (
    <Missing
      heading={texts.noShift}
      action={
        isOpen && (
          <AppLink href={SHIFTS_ADDRESS} className={mainButton}>
            {texts.openShifts}
          </AppLink>
        )
      }
    >
      {today ? (
        <p>
          {texts.shiftOfToday} <span className="num">{countReceipts(today.receiptCount)}</span>, <span className="num">{formatMoney(today.total)}</span>. {texts.tomorrow}
        </p>
      ) : (
        isOpen && <p>{texts.noShiftAdvice}</p>
      )}
    </Missing>
  );
}

/** More buttons would only be the list below once more. */
const MOST_BUTTONS = 3;

function NoTarget({ venues }: { readonly venues: readonly MorningVenue[] }) {
  const opens = useOpens();
  if (!venues.some(({ id }) => opens(planAddress(id)))) {
    return (
      <Missing heading={texts.noTarget}>
        <p>{texts.noTargetAdvice}</p>
        <p className="mt-1.5">{whoDoesIt.plan}</p>
      </Missing>
    );
  }
  const isOne = venues.length === 1;
  const isShort = venues.length <= MOST_BUTTONS;
  return (
    <Missing
      heading={texts.noTarget}
      action={
        isShort &&
        venues.map(({ id, name }) => (
          <AppLink key={id} href={planAddress(id)} className={cn(mainButton, 'py-2 whitespace-normal max-sm:w-full')}>
            <span className="min-w-0 wrap-anywhere">{isOne ? texts.setTarget : name}</span>
            <ArrowRight aria-hidden className="size-[18px] shrink-0" />
          </AppLink>
        ))
      }
    >
      <p>{texts.noTargetAdvice}</p>
      {!isOne && <p className="mt-1.5">{isShort ? texts.setTargets : texts.setTargetsBelow}</p>}
    </Missing>
  );
}
