import { ArrowDown, ArrowUp, CircleCheck, FileQuestionMark, History, Hourglass, type LucideIcon, PencilLine } from 'lucide-react';
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from 'react';

import { COUNT_ADDRESS, JOURNAL_ADDRESS, RECEIPT_ADDRESS, STOCK_ADDRESS } from '@/addresses.ts';
import { AppLink } from '@/components/AppLink.tsx';
import { ConnectionNotice } from '@/components/ConnectionNotice.tsx';
import { EmptyCard } from '@/components/EmptyCard.tsx';
import { InfoCard } from '@/components/InfoCard.tsx';
import { LoadingCard } from '@/components/LoadingCard.tsx';
import { Card } from '@/components/ui/card.tsx';
import { usePersonalForm } from '@/forms/personal-forms.ts';
import { mainButton, secondButton } from '@/lib/button-look.ts';
import { decodeId } from '@/lib/decode-id.ts';
import { formatMoment } from '@/lib/format.ts';
import { requestUntil } from '@/lib/request-until.ts';
import { type Memory, useQuestion } from '@/lib/use-question.ts';
import { cn } from '@/lib/utils.ts';
import { formatQuantity } from '@/stock/format.ts';
import type { StockRights } from '@/stock/texts.ts';
import { useAddress } from '@/use-address.ts';
import { useOpens } from '@/use-opens.ts';

import { askCount, type CountLine, type ShownCount } from './ask-count.ts';
import { beginWith, countFormOf, findRecorded, USUAL_PAUSE_MS } from './count-memory.ts';
import { describeSum, explainBelowZero, findFirstDifference, inOrderOfResult } from './describe-difference.ts';
import { DifferenceText } from './DifferenceText.tsx';
import { type CountRest, findRest } from './entered-count.ts';
import { describeRest, resultTexts as texts, unknownCount } from './texts.ts';

export function CountResultPage() {
  const id = decodeId(useAddress().slice(COUNT_ADDRESS.length + 1));
  // Another count is another page: nothing of this one may stay.
  return <CountResult key={id} id={id} />;
}

function CountResult({ id }: { readonly id: string }) {
  const recorded = findRecorded(id);
  const countForm = usePersonalForm(countFormOf);
  const memory = useMemo((): Memory<ShownCount | null> => ({ data: findRecorded(id) }), [id]);
  const ask = useCallback((signal: AbortSignal) => askCount(requestUntil(signal), id), [id]);
  const { state, data: count, now } = useQuestion(memory, ask, USUAL_PAUSE_MS);
  const rest = findRest(useSyncExternalStore(countForm.subscribe, countForm.getState).entered, id);
  const isDown = state === 'server-down' || state === 'database-down';
  const where = count?.venueId;
  const opens = useOpens();
  const rights = { mayReceive: opens(RECEIPT_ADDRESS, where), mayKeep: opens(COUNT_ADDRESS, where) };

  return (
    <>
      <div className="flex flex-col gap-1.5 px-2 pt-2 pb-1">
        <h1 className="text-3xl font-medium tracking-tight">{texts.heading}</h1>
        {count && <About count={count} now={now} />}
      </div>
      <div aria-live="polite" className="empty:hidden">
        {isDown && <ConnectionNotice state={state}>{count && texts.olderData}</ConnectionNotice>}
      </div>
      {count === undefined && !isDown && <LoadingCard text={texts.loading} />}
      {count === null && <UnknownCount />}
      {count && (
        <>
          <Sums count={count} isJustRecorded={recorded !== undefined} />
          {rest && rights.mayKeep && <Rest rest={rest} />}
          {count.lines.some((line) => findFirstDifference(line) !== undefined) && <InfoCard Icon={History}>{texts.changed}</InfoCard>}
          <Card className="gap-0 px-4 py-1 shadow-card ring-0 sm:px-5">
            <ul className="divide-y">
              {inOrderOfResult(count.lines).map((line) => (
                <ResultLine key={line.stockItemId} line={line} rights={rights} />
              ))}
            </ul>
          </Card>
          <WaysOn warehouseId={count.warehouseId} mayKeep={rights.mayKeep} />
        </>
      )}
    </>
  );
}

function UnknownCount() {
  return (
    <>
      <EmptyCard Icon={FileQuestionMark} heading={unknownCount.heading}>
        {unknownCount.explanation}
      </EmptyCard>
      <AppLink href={JOURNAL_ADDRESS} className={cn(mainButton, 'sm:self-center')}>
        {texts.openJournal}
      </AppLink>
    </>
  );
}

/** Where, who and when. */
function About({ count: { warehouseName, userName, happenedAt }, now }: { readonly count: ShownCount; readonly now: Date }) {
  return (
    <div className="flex flex-col gap-0.5 text-[15px] text-muted-foreground">
      <p className="wrap-anywhere">{warehouseName}</p>
      <p className="wrap-anywhere">
        {userName}, <span className="num">{formatMoment(happenedAt, now)}</span>
      </p>
    </div>
  );
}

/** Apart from each other: too much of one thing does not make up for another one that is missing. */
function Sums({ count: { lines, shortageCost, surplusCost }, isJustRecorded }: { readonly count: ShownCount; readonly isJustRecorded: boolean }) {
  return (
    <Card className="gap-4 bg-hero p-5 text-hero-foreground ring-0 sm:p-6">
      {isJustRecorded && <JustRecorded />}
      <dl className="grid gap-4 sm:grid-cols-2">
        <Sum Icon={ArrowDown} name={texts.shortages} value={describeSum(lines, 'shortage', shortageCost)} />
        <Sum Icon={ArrowUp} name={texts.surpluses} value={describeSum(lines, 'surplus', surplusCost)} />
      </dl>
    </Card>
  );
}

/** Takes the focus: the form that had it is gone. */
function JustRecorded() {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus({ preventScroll: true }), []);
  return (
    <h2 ref={heading} tabIndex={-1} className="flex items-center gap-2 text-lg font-medium tracking-tight outline-none">
      <CircleCheck aria-hidden className="size-5 shrink-0" />
      {texts.recorded}
    </h2>
  );
}

function Sum({ Icon, name, value }: { readonly Icon: LucideIcon; readonly name: string; readonly value: string }) {
  return (
    <div className="min-w-0">
      <dt className="flex items-center gap-1.5 text-[15px]">
        <Icon aria-hidden className="size-4 shrink-0" />
        {name}
      </dt>
      <dd className="num text-2xl leading-tight font-medium tracking-tight">{value}</dd>
    </div>
  );
}

function Rest({ rest: { warehouseId, size } }: { readonly rest: CountRest }) {
  const form = usePersonalForm(countFormOf);
  return (
    <WayOn Icon={Hourglass} text={describeRest(size)}>
      <AppLink href={COUNT_ADDRESS} onClickCapture={() => beginWith(warehouseId, form)} className={cn(mainButton, 'shrink-0')}>
        {texts.countRest}
      </AppLink>
    </WayOn>
  );
}

/** To count once more is offered for every count: the page does not guess which number is wrong. */
function WaysOn({ warehouseId, mayKeep }: Pick<ShownCount, 'warehouseId'> & { readonly mayKeep: boolean }) {
  const form = usePersonalForm(countFormOf);
  /** Of this count, whatever was looked at last: the same item may lie in another warehouse too. */
  const goThere = (): void => {
    beginWith(warehouseId, form);
  };
  return (
    <>
      {mayKeep && (
        <WayOn Icon={PencilLine} text={texts.mistyped}>
          <AppLink href={COUNT_ADDRESS} onClickCapture={goThere} className={cn(secondButton, 'shrink-0')}>
            {texts.countAgain}
          </AppLink>
        </WayOn>
      )}
      <AppLink href={STOCK_ADDRESS} onClickCapture={goThere} className={cn(secondButton, 'sm:self-start')}>
        {texts.openStock}
      </AppLink>
    </>
  );
}

/** Something to know, and where to go because of it. */
function WayOn({ Icon, text, children }: { readonly Icon: LucideIcon; readonly text: string; readonly children: ReactNode }) {
  return (
    <Card className="gap-4 p-4 text-[15px] leading-snug shadow-card ring-0 sm:flex-row sm:items-center sm:justify-between sm:p-5">
      <p className="flex min-w-0 gap-3">
        <Icon aria-hidden className="mt-0.5 size-5 shrink-0" />
        <span className="min-w-0 text-pretty">{text}</span>
      </p>
      {children}
    </Card>
  );
}

/** What was counted and what the books say, and on a wide screen the difference beside them. */
function ResultLine({ line, rights }: { readonly line: CountLine; readonly rights: StockRights }) {
  const { name, unit, counted, bookQuantity } = line;
  const [first, belowZero] = [findFirstDifference(line), explainBelowZero(line, rights)];
  return (
    <li className="grid gap-x-6 gap-y-2 py-4 text-[15px] leading-snug md:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
      <div className="flex min-w-0 flex-col gap-1">
        <p className="px-1 text-base leading-snug font-medium wrap-anywhere">{name}</p>
        <dl className="flex flex-wrap gap-x-5 gap-y-1 px-1 text-muted-foreground">
          <Figure name={texts.counted} value={formatQuantity(counted, unit)} />
          <Figure name={texts.books} value={formatQuantity(bookQuantity, unit)} />
        </dl>
      </div>
      <div className="flex min-w-0 flex-col gap-1 px-1">
        <DifferenceText difference={line} unit={unit} />
        {first !== undefined && <p className="pl-5.5 tabular-nums">{first}</p>}
        {belowZero !== undefined && <p className="pl-5.5 text-pretty">{belowZero}</p>}
      </div>
    </li>
  );
}

function Figure({ name, value }: { readonly name: string; readonly value: string }) {
  return (
    <div className="flex gap-1.5">
      <dt>{name}</dt>
      <dd className="num font-medium text-foreground">{value}</dd>
    </div>
  );
}
