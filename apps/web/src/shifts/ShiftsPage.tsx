import {
  ChevronRight,
  CloudAlert,
  FileQuestionMark,
  HardDrive,
  KeyRound,
  type LucideIcon,
  ReceiptText,
  Unplug,
} from 'lucide-react';

import { shiftAddress } from '@/addresses.ts';
import { AppLink } from '@/components/AppLink.tsx';
import { ConnectionNotice } from '@/components/ConnectionNotice.tsx';
import { EmptyCard } from '@/components/EmptyCard.tsx';
import { LoadingCard } from '@/components/LoadingCard.tsx';
import { Notice } from '@/components/Notice.tsx';
import { Card } from '@/components/ui/card.tsx';
import type { QuestionView } from '@/lib/use-question.ts';
import { cn } from '@/lib/utils.ts';

import type { Shift, ShiftsReport } from './ask-shifts.ts';
import { CostLine, IncompleteNote } from './CostSummary.tsx';
import { viewCosts } from './costs.ts';
import { countReceipts, formatCalculatedMoney, formatMoney, formatPercent, formatTime } from './format.ts';
import { shownDayOf } from './shown-day.ts';
import { chooseEmptyText, describeNextAttempt, describeUpdate } from './notices.ts';
import { emptyTexts, pageTexts, problemTexts } from './texts.ts';
import { isProblem, type Problem } from './problems.ts';
import { useShifts } from './use-shifts.ts';

const problemIcons: Readonly<Record<Problem, LucideIcon>> = {
  no_free_place: Unplug,
  login_refused: KeyRound,
  till_unavailable: CloudAlert,
  till_answer_wrong: FileQuestionMark,
  not_saved: HardDrive,
};

export function ShiftsPage() {
  const view = useShifts();
  const { state, data: report, now } = view;
  const update = state === 'answered' && report ? describeUpdate(report.exchange, now) : undefined;

  return (
    <>
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 px-2 pt-2 pb-1">
        <h1 className="text-3xl font-medium tracking-tight">{pageTexts.heading}</h1>
        {update !== undefined && <p className="num text-sm text-muted-foreground">{update}</p>}
      </div>
      {/* Always there: a screen reader tells only about changes inside of a block that it knows already. */}
      <div aria-live="polite" className="empty:hidden">
        <Trouble {...view} />
      </div>
      {state === 'loading' && !report && <LoadingCard text={pageTexts.loading} />}
      {report && <Shifts report={report} isCurrent={state === 'answered'} now={now} />}
    </>
  );
}

/** What is wrong right now, above everything else. The list below stays. */
function Trouble({ state, data: report, now }: QuestionView<ShiftsReport>) {
  if (state === 'server-down' || state === 'database-down') {
    return <ConnectionNotice state={state}>{report && report.shifts.length > 0 && pageTexts.olderData}</ConnectionNotice>;
  }
  if (!report || !isProblem(report.exchange.state)) return undefined;
  const { heading, explanation } = problemTexts[report.exchange.state];
  return (
    <Notice Icon={problemIcons[report.exchange.state]} heading={heading}>
      {explanation} <span className="font-medium">{describeNextAttempt(report.exchange, now)}</span>
    </Notice>
  );
}

interface ShiftsProps {
  readonly report: ShiftsReport;
  /** Whether it is the last word of the server. */
  readonly isCurrent: boolean;
  readonly now: Date;
}

function Shifts({ report: { exchange, shifts }, isCurrent, now }: ShiftsProps) {
  const [newest, ...earlier] = shifts;
  if (!newest) {
    // Why there is nothing is known only from a fresh answer.
    if (!isCurrent) return undefined;
    const { heading, explanation } = emptyTexts[chooseEmptyText(exchange)];
    return (
      <EmptyCard Icon={ReceiptText} heading={heading}>
        {explanation}
      </EmptyCard>
    );
  }
  const isGoingOn = newest.closedAt === null;
  const listed = isGoingOn ? earlier : shifts;
  return (
    <>
      {isGoingOn && <CurrentShift shift={newest} now={now} />}
      {listed.length > 0 && (
        <Card className="gap-0 px-2 py-2 shadow-card ring-0 sm:px-3 sm:py-3">
          <ul>
            {listed.map((shift) => (
              <ShiftRow key={shift.id} shift={shift} now={now} />
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}

/** In characters. A sum of ten million and more would not fit into a phone. */
const LONGEST_LARGE_TOTAL = 12;

/** The shift that is going on is what a manager looks for first. All of it is a link to the rest. */
function CurrentShift({ shift, now }: { readonly shift: Shift; readonly now: Date }) {
  const total = formatMoney(shift.total);
  return (
    <Card className="bg-hero p-0 text-hero-foreground ring-0">
      <AppLink href={shiftAddress(shift.id)} className="flex flex-col gap-5 p-5 sm:p-7">
        <span className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <span className="text-[17px] font-medium tracking-tight">{shownDayOf(shift, now)}</span>
          <OpenMark className="bg-hero-foreground text-hero" />
        </span>
        <span
          className={cn(
            'num leading-none font-medium tracking-tight wrap-anywhere whitespace-normal',
            total.length > LONGEST_LARGE_TOTAL ? 'text-[clamp(1.5rem,7.5vw,4.5rem)]' : 'text-[clamp(2.25rem,11vw,4.5rem)]',
          )}
        >
          {total}
        </span>
        <CurrentCosts shift={shift} />
        <span className="flex items-end justify-between gap-3 text-base">
          <span className="flex min-w-0 flex-wrap gap-x-5 gap-y-1">
            <span className="num">{countReceipts(shift.receiptCount)}</span>
            <span>
              {pageTexts.shift} <span className="num">{shift.number}</span>, {pageTexts.since}{' '}
              <span className="num">{formatTime(shift.openedAt)}</span>
            </span>
          </span>
          <ChevronRight aria-hidden className="size-5 shrink-0" />
        </span>
      </AppLink>
    </Card>
  );
}

function CurrentCosts({ shift }: { readonly shift: Shift }) {
  const costs = viewCosts(shift.costing, shift.receiptCount);
  if (!costs) return undefined;
  if (costs.state !== 'known') return <span className="text-base">{costs.state === 'calculating' ? pageTexts.calculating : pageTexts.unknownCost}</span>;
  return (
    <div className="flex flex-col gap-2 text-[15px]">
      <dl className="flex flex-wrap gap-x-10 gap-y-3">
        <Amount name={pageTexts.cost} value={formatCalculatedMoney(costs.cost)} />
        {costs.foodCost !== null && <Amount name={pageTexts.foodCost} value={formatPercent(costs.foodCost)} />}
      </dl>
      <IncompleteNote costs={costs} />
    </div>
  );
}

function Amount({ name, value }: { readonly name: string; readonly value: string }) {
  return (
    <div>
      <dt className="text-sm">{name}</dt>
      <dd className="num text-[22px] leading-tight font-medium tracking-tight">{value}</dd>
    </div>
  );
}

function OpenMark({ className }: { readonly className: string }) {
  return (
    <span className={cn('inline-flex min-h-7 items-center rounded-full px-3 text-sm font-medium', className)}>
      {pageTexts.open}
    </span>
  );
}

/** What it is on the left, the money on the right. Costs stand below, because they are not always there. */
function ShiftRow({ shift, now }: { readonly shift: Shift; readonly now: Date }) {
  return (
    <li className="not-first:border-t">
      <AppLink
        href={shiftAddress(shift.id)}
        className="grid grid-cols-[minmax(0,1fr)_1.25rem] items-center gap-x-2 rounded-2xl px-3 py-3.5 hover:bg-muted sm:gap-x-4"
      >
        <div className="flex min-w-0 flex-col gap-1 text-sm text-muted-foreground sm:text-[15px]">
          <div className="flex items-baseline justify-between gap-4 text-foreground">
            <p className="min-w-0 text-[15px] leading-snug font-medium sm:text-base">{shownDayOf(shift, now)}</p>
            {/* An enormous sum breaks into two lines, so that it leaves the day its place. */}
            <p className="num max-w-[70%] shrink-0 text-right text-base font-medium wrap-anywhere whitespace-normal sm:text-[17px]">{formatMoney(shift.total)}</p>
          </div>
          <div className="flex items-baseline justify-between gap-4">
            <p className="min-w-0">
              {pageTexts.shift} <span className="num">{shift.number}</span>
              {shift.closedAt === null ? (
                <OpenMark className="ml-2 bg-good-soft text-good" />
              ) : (
                <>
                  , {pageTexts.closed} <span className="num">{formatTime(shift.closedAt)}</span>
                </>
              )}
            </p>
            <p className="num text-right">{countReceipts(shift.receiptCount)}</p>
          </div>
          <CostLine shift={shift} />
        </div>
        <ChevronRight aria-hidden className="size-5 text-muted-foreground" />
      </AppLink>
    </li>
  );
}
