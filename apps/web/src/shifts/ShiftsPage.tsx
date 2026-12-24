import {
  CloudAlert,
  DatabaseZap,
  FileQuestionMark,
  HardDrive,
  KeyRound,
  type LucideIcon,
  ReceiptText,
  ServerOff,
  Unplug,
} from 'lucide-react';
import type { ReactNode } from 'react';

import { Card } from '@/components/ui/card.tsx';
import { Skeleton } from '@/components/ui/skeleton.tsx';
import { cn } from '@/lib/utils.ts';
import { stateTexts } from '@/system/texts.ts';
import { TextWithCommand } from '@/system/TextWithCommand.tsx';

import type { ExchangeReport, Shift, ShiftsReport } from './ask-shifts.ts';
import { countReceipts, formatDay, formatMoney, formatTime, localDayOf } from './format.ts';
import { describeNextAttempt, describeUpdate } from './notices.ts';
import { emptyTexts, pageTexts, problemTexts } from './texts.ts';
import { isProblem, type Problem } from './problems.ts';
import { type ShiftsView, useShifts } from './use-shifts.ts';

const problemIcons: Readonly<Record<Problem, LucideIcon>> = {
  no_free_place: Unplug,
  login_refused: KeyRound,
  till_unavailable: CloudAlert,
  till_answer_wrong: FileQuestionMark,
  not_saved: HardDrive,
};

export function ShiftsPage() {
  const view = useShifts();
  const { state, report, now } = view;
  const update = state === 'answered' && report ? describeUpdate(report.exchange, now) : undefined;

  return (
    <main className="flex flex-1 flex-col gap-3 pb-12 sm:gap-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 px-2 pt-2 pb-1">
        <h1 className="text-3xl font-medium tracking-tight">{pageTexts.heading}</h1>
        {update !== undefined && <p className="num text-sm text-muted-foreground">{update}</p>}
      </div>
      {/* Always there: a screen reader tells only about changes inside of a block that it knows already. */}
      <div aria-live="polite" className="empty:hidden">
        <Trouble {...view} />
      </div>
      {state === 'loading' && !report && <Loading />}
      {report && <Shifts report={report} isCurrent={state === 'answered'} now={now} />}
    </main>
  );
}

/** What is wrong right now, above everything else. The list below stays. */
function Trouble({ state, report, now }: ShiftsView) {
  if (state === 'server-down' || state === 'database-down') {
    const { heading, explanation } = stateTexts[state];
    return (
      <Notice Icon={state === 'server-down' ? ServerOff : DatabaseZap} heading={heading}>
        <TextWithCommand text={explanation} />
        {report && report.shifts.length > 0 && ` ${pageTexts.olderData}`}
      </Notice>
    );
  }
  if (!report || !isProblem(report.exchange.state)) return undefined;
  const { heading, explanation } = problemTexts[report.exchange.state];
  return (
    <Notice Icon={problemIcons[report.exchange.state]} heading={heading}>
      {explanation} <span className="font-medium">{describeNextAttempt(report.exchange, now)}</span>
    </Notice>
  );
}

interface NoticeProps {
  readonly Icon: LucideIcon;
  readonly heading: string;
  readonly children: ReactNode;
}

function Notice({ Icon, heading, children }: NoticeProps) {
  return (
    <Card className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-4 gap-y-3 bg-bad-soft p-5 text-foreground ring-0 sm:gap-y-1 sm:p-6">
      <span className="flex size-11 items-center justify-center rounded-full bg-bad text-bad-soft sm:row-span-2 sm:self-start">
        <Icon aria-hidden className="size-5" />
      </span>
      <h2 className="text-lg leading-snug font-medium tracking-tight">{heading}</h2>
      <p className="col-span-2 text-[15px] leading-relaxed text-pretty sm:col-span-1">{children}</p>
    </Card>
  );
}

interface ShiftsProps {
  readonly report: ShiftsReport;
  /** Whether it is the last word of the server. */
  readonly isCurrent: boolean;
  readonly now: Date;
}

function emptyReasonOf(state: ExchangeReport['state']): keyof typeof emptyTexts {
  if (state === 'not_saved') return 'notSaved';
  return isProblem(state) ? 'trouble' : state;
}

function Shifts({ report: { exchange, shifts }, isCurrent, now }: ShiftsProps) {
  const [newest, ...earlier] = shifts;
  if (!newest) {
    // Why there is nothing is known only from a fresh answer.
    if (!isCurrent) return undefined;
    return <Empty {...emptyTexts[emptyReasonOf(exchange.state)]} />;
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

/** Until the first sale the till does not say which day the shift belongs to. */
function dayOf({ accountingDay, openedAt }: Shift, now: Date): string {
  return formatDay(accountingDay ?? localDayOf(openedAt), now);
}

/** In characters. A sum of ten million and more would not fit into a phone. */
const LONGEST_LARGE_TOTAL = 12;

/** The shift that is going on is what a manager looks for first. */
function CurrentShift({ shift, now }: { readonly shift: Shift; readonly now: Date }) {
  const total = formatMoney(shift.total);
  return (
    <Card className="gap-5 bg-hero p-5 text-hero-foreground ring-0 sm:p-7">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <p className="text-[17px] font-medium tracking-tight">{dayOf(shift, now)}</p>
        <OpenMark className="bg-hero-foreground text-hero" />
      </div>
      <p
        className={cn(
          'num leading-none font-medium tracking-tight wrap-anywhere whitespace-normal',
          total.length > LONGEST_LARGE_TOTAL ? 'text-[clamp(1.5rem,7.5vw,4.5rem)]' : 'text-[clamp(2.25rem,11vw,4.5rem)]',
        )}
      >
        {total}
      </p>
      <p className="flex flex-wrap gap-x-5 gap-y-1 text-base">
        <span className="num">{countReceipts(shift.receiptCount)}</span>
        <span>
          {pageTexts.shift} <span className="num">{shift.number}</span>, {pageTexts.since}{' '}
          <span className="num">{formatTime(shift.openedAt)}</span>
        </span>
      </p>
    </Card>
  );
}

function OpenMark({ className }: { readonly className: string }) {
  return (
    <span className={cn('inline-flex min-h-7 items-center rounded-full px-3 text-sm font-medium', className)}>
      {pageTexts.open}
    </span>
  );
}

/** On a phone two lines, on a wide screen one. */
function ShiftRow({ shift, now }: { readonly shift: Shift; readonly now: Date }) {
  return (
    <li className="grid gap-y-1 rounded-2xl px-3 py-3 sm:grid-cols-[minmax(0,1.1fr)_minmax(0,1.2fr)_6.5rem_minmax(8rem,auto)] sm:items-baseline sm:gap-x-4 sm:py-3.5 sm:hover:bg-muted">
      <div className="flex items-baseline justify-between gap-4 sm:contents">
        <p className="min-w-0 text-[15px] leading-snug font-medium sm:text-base">{dayOf(shift, now)}</p>
        <p className="num max-w-[70%] shrink-0 text-right text-base font-medium wrap-anywhere whitespace-normal sm:order-last sm:max-w-none sm:text-[17px]">{formatMoney(shift.total)}</p>
      </div>
      <div className="flex items-baseline justify-between gap-4 text-sm text-muted-foreground sm:contents sm:text-[15px]">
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
    </li>
  );
}

function Empty({ heading, explanation }: { readonly heading: string; readonly explanation: string }) {
  return (
    <Card className="items-center gap-4 px-6 py-14 text-center shadow-card ring-0 sm:py-20">
      <span className="flex size-14 items-center justify-center rounded-full bg-muted text-muted-foreground">
        <ReceiptText aria-hidden className="size-6" />
      </span>
      <div className="flex max-w-sm flex-col gap-1.5">
        <h2 className="text-xl font-medium tracking-tight">{heading}</h2>
        <p className="text-base text-pretty text-muted-foreground">{explanation}</p>
      </div>
    </Card>
  );
}

const ROWS_WHILE_LOADING = 4;

function Loading() {
  return (
    <Card className="gap-5 p-5 shadow-card ring-0 sm:p-6">
      <p className="text-base text-muted-foreground">
        {pageTexts.loading}
      </p>
      {Array.from({ length: ROWS_WHILE_LOADING }, (_, row) => (
        <div key={row} aria-hidden className="flex items-center justify-between gap-6">
          <Skeleton className="h-5 w-2/5 rounded-full bg-border" />
          <Skeleton className="h-5 w-1/4 rounded-full bg-border" />
        </div>
      ))}
    </Card>
  );
}
