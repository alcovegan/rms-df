import { ArrowLeft, CircleHelp, FileQuestionMark, History } from 'lucide-react';
import { type ReactNode, useCallback, useMemo } from 'react';

import { NEW_RECIPE_ADDRESS, SHIFTS_ADDRESS } from '@/addresses.ts';
import { AppLink } from '@/components/AppLink.tsx';
import { ConnectionNotice } from '@/components/ConnectionNotice.tsx';
import { EmptyCard } from '@/components/EmptyCard.tsx';
import { LoadingCard } from '@/components/LoadingCard.tsx';
import { Card } from '@/components/ui/card.tsx';
import { mainButton } from '@/lib/button-look.ts';
import { decodeId } from '@/lib/decode-id.ts';
import { type Memory, useQuestion } from '@/lib/use-question.ts';
import { cn } from '@/lib/utils.ts';
import type { Where } from '@/session/person-context.ts';
import { formatQuantity } from '@/stock/format.ts';
import { useAddress } from '@/use-address.ts';

import { askShift, type DishProblem, findCorrections, type MissingItem, type ShiftDetails, type SoldDish, type TakenItem } from './ask-shift.ts';
import { describeProblem, explainMissingCost } from './cost-reason.ts';
import { viewCosts } from './costs.ts';
import { IncompleteNote } from './CostSummary.tsx';
import { countReceipts, formatCalculatedMoney, formatMoment, formatMoney, formatPercent, formatPortions, formatTime } from './format.ts';
import { shownDayOf } from './shown-day.ts';
import { costWords, pageTexts, shiftTexts as texts, unknownShift } from './texts.ts';
import { useWhoSolves } from './use-who-solves.ts';

export function ShiftPage() {
  const shiftId = decodeId(useAddress().slice(SHIFTS_ADDRESS.length + 1));
  // Another shift is another page: nothing of this one may stay.
  return <OneShift key={shiftId} shiftId={shiftId} />;
}

function OneShift({ shiftId }: { readonly shiftId: string }) {
  const memory = useMemo((): Memory<ShiftDetails | null> => ({ data: undefined }), []);
  const ask = useCallback(() => askShift(fetch, shiftId), [shiftId]);
  const { state, data: shift, now } = useQuestion(memory, ask);
  const isDown = state === 'server-down' || state === 'database-down';

  return (
    <>
      <div className="flex flex-col gap-1.5 px-2 pt-2 pb-1">
        {shift !== null && (
          <AppLink href={SHIFTS_ADDRESS} className="-ml-1 flex min-h-11 items-center gap-1.5 self-start px-1 text-[15px] font-medium text-muted-foreground hover:text-foreground">
            <ArrowLeft aria-hidden className="size-4" />
            {texts.all}
          </AppLink>
        )}
        <h1 className="text-3xl font-medium tracking-tight">{shift ? `${pageTexts.shift} ${shift.number}` : pageTexts.shift}</h1>
        {shift && <About shift={shift} now={now} />}
      </div>
      <div aria-live="polite" className="empty:hidden">
        {isDown && <ConnectionNotice state={state}>{shift && pageTexts.olderData}</ConnectionNotice>}
      </div>
      {shift === undefined && !isDown && <LoadingCard text={texts.loading} />}
      {shift === null && <UnknownShift />}
      {shift && (
        <>
          <Summary shift={shift} />
          <Dishes shift={shift} />
          {shift.taken.length > 0 && <Taken items={shift.taken} />}
          <Corrections shift={shift} now={now} />
        </>
      )}
    </>
  );
}

function UnknownShift() {
  return (
    <>
      <EmptyCard Icon={FileQuestionMark} heading={unknownShift.heading}>
        {unknownShift.explanation}
      </EmptyCard>
      <AppLink href={SHIFTS_ADDRESS} className={cn(mainButton, 'sm:self-start')}>
        {texts.all}
      </AppLink>
    </>
  );
}

/** Which day, from when to when, and where the till works. */
function About({ shift, now }: { readonly shift: ShiftDetails; readonly now: Date }) {
  const { openedAt, closedAt, pointOfSale } = shift;
  return (
    <div className="flex flex-col gap-0.5 text-[15px] text-muted-foreground">
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span>
          {shownDayOf(shift, now)}, {texts.from} <span className="num">{formatTime(openedAt)}</span>
          {closedAt !== null && (
            <>
              , {pageTexts.closed} <span className="num">{formatTime(closedAt)}</span>
            </>
          )}
        </span>
        {closedAt === null && <span className="inline-flex min-h-7 items-center rounded-full bg-good-soft px-3 text-sm font-medium text-good">{pageTexts.open}</span>}
      </p>
      <p className="wrap-anywhere">{pointOfSale ? `${pointOfSale.name}. ${pointOfSale.warehouseName}` : texts.noPointOfSale}</p>
    </div>
  );
}

/** The three numbers that an owner opens the shift for. */
function Summary({ shift }: { readonly shift: ShiftDetails }) {
  const costs = viewCosts(shift.costing, shift.receiptCount);
  const reason = explainMissingCost(shift.dishes);
  return (
    <Card className="gap-4 bg-hero p-5 text-hero-foreground ring-0 sm:p-7">
      <dl className="flex flex-wrap gap-x-8 gap-y-4 md:grid md:grid-cols-3">
        <Figure name={pageTexts.revenue} value={formatMoney(shift.total)} isFirst>
          <span className="num">{countReceipts(shift.receiptCount)}</span>
        </Figure>
        {costs?.state === 'known' && <Figure name={pageTexts.cost} value={formatCalculatedMoney(costs.cost)} />}
        {costs?.state === 'known' && costs.foodCost !== null && <Figure name={pageTexts.foodCost} value={formatPercent(costs.foodCost)} />}
        {costs?.state === 'calculating' && <Figure name={pageTexts.cost} value={costWords.calculating} />}
        {costs?.state === 'unknown' && (
          <Figure name={pageTexts.cost} value={costWords.unknown} isWide>
            {reason}
          </Figure>
        )}
      </dl>
      {costs?.state === 'known' && costs.revenueWithoutCost !== undefined && (
        <div className="border-t border-current/15 pt-4 text-[15px]">
          <IncompleteNote costs={costs} reason={reason} />
        </div>
      )}
    </Card>
  );
}

interface FigureProps {
  readonly name: string;
  readonly value: string;
  /** On a phone the revenue has a line of its own, and the two others stand below it side by side. */
  readonly isFirst?: boolean;
  /** On a wide screen it takes the place of the food cost too, for the text below it. */
  readonly isWide?: boolean;
  readonly children?: ReactNode;
}

function Figure({ name, value, isFirst = false, isWide = false, children }: FigureProps) {
  return (
    <div className={cn('min-w-0', isFirst && 'max-md:w-full', isWide && 'md:col-span-2')}>
      <dt className="text-sm">{name}</dt>
      <dd className={cn('num leading-tight font-medium tracking-tight wrap-anywhere whitespace-normal md:text-4xl', isFirst ? 'text-[clamp(1.75rem,10vw,2.75rem)]' : 'text-2xl')}>
        {value}
      </dd>
      {children !== undefined && <dd className="text-[15px] text-pretty wrap-anywhere">{children}</dd>}
    </div>
  );
}

function Section({ heading, children }: { readonly heading: string; readonly children: ReactNode }) {
  return (
    <Card className="gap-1 px-2 py-4 shadow-card ring-0 sm:px-3 sm:py-5">
      <h2 className="px-3 pb-1 text-lg leading-snug font-medium tracking-tight">{heading}</h2>
      {children}
    </Card>
  );
}

function Dishes({ shift: { dishes, pointOfSale } }: { readonly shift: ShiftDetails }) {
  return (
    <Section heading={texts.dishes}>
      {dishes.length === 0 ? (
        <p className="px-3 text-[15px] text-muted-foreground">{texts.noDishes}</p>
      ) : (
        <ul>
          {dishes.map((dish) => (
            <DishRow key={JSON.stringify([dish.dishCode, dish.dishName])} dish={dish} where={pointOfSale?.venueId ?? undefined} />
          ))}
        </ul>
      )}
    </Section>
  );
}

/**
 * The numbers stand in two pairs below the name, on a wide screen in columns beside it. On a tablet the columns would
 * leave the name so little room that even a short one breaks, beside the empty place of a cost that is not known.
 */
function DishRow({ dish: { dishCode, dishName, quantity, sum, cost, foodCost, problem, missing }, where }: { readonly dish: SoldDish; readonly where: Where }) {
  // Whoever does not see the costs gets no empty columns for them either.
  const columns = cost === undefined ? 'lg:grid-cols-[minmax(0,1fr)_7.5rem_9rem]' : 'lg:grid-cols-[minmax(0,1fr)_7.5rem_9rem_9rem_5rem]';
  return (
    <li className={cn('grid grid-cols-2 items-baseline gap-x-4 gap-y-1 px-3 py-3.5 not-first:border-t', columns)}>
      <p className="col-span-2 text-base leading-snug font-medium wrap-anywhere lg:col-span-1">{dishName ?? texts.nameless}</p>
      <p className="num text-[15px] text-muted-foreground lg:text-right">{formatPortions(quantity)}</p>
      <p className="num text-right text-base font-medium wrap-anywhere whitespace-normal">{formatMoney(sum)}</p>
      {cost != null && (
        <div className="col-span-2 flex flex-wrap justify-between gap-x-4 gap-y-1 lg:contents">
          <p className="text-[15px] text-muted-foreground lg:text-right">
            <span className="text-sm lg:block">{pageTexts.cost}</span> <span className="num font-medium text-foreground">{formatCalculatedMoney(cost)}</span>
          </p>
          <p className="text-right text-[15px] text-muted-foreground">
            {foodCost != null && (
              <>
                <span className="text-sm lg:block">{pageTexts.foodCost}</span> <span className="num font-medium text-foreground">{formatPercent(foodCost)}</span>
              </>
            )}
          </p>
        </div>
      )}
      {problem != null && <Problem problem={problem} dishCode={dishCode} missing={missing} where={where} />}
    </li>
  );
}

interface ProblemProps {
  readonly problem: DishProblem;
  readonly dishCode: string | null;
  readonly missing: readonly MissingItem[] | undefined;
  /** The venue that has sold it. */
  readonly where: Where;
}

function Problem({ problem, dishCode, missing, where }: ProblemProps) {
  const { name, advice } = describeProblem(problem, missing, useWhoSolves(where)(problem));
  return (
    <div className="col-span-2 mt-1 flex flex-col gap-1.5 rounded-2xl bg-muted p-3 text-[15px] leading-snug lg:col-span-full">
      <p className="flex items-start gap-1.5 font-medium">
        <CircleHelp aria-hidden className="mt-0.5 size-4 shrink-0" />
        <span className={cn(problem === 'no_price_yet' && 'min-w-0 text-pretty wrap-anywhere')}>{name}</span>
        {problem === 'unmatched' && dishCode !== null && (
          <span className="min-w-0 font-normal wrap-anywhere text-muted-foreground">
            {texts.code} {dishCode}
          </span>
        )}
      </p>
      <p className="text-pretty text-muted-foreground">{advice}</p>
      {problem === 'no_recipe' && (
        <AppLink href={NEW_RECIPE_ADDRESS} className="-mb-2 flex min-h-11 items-center self-start font-medium underline underline-offset-4">
          {texts.writeRecipe}
        </AppLink>
      )}
    </div>
  );
}

function Taken({ items }: { readonly items: readonly TakenItem[] }) {
  return (
    <Section heading={texts.taken}>
      <ul>
        {items.map(({ stockItemId, name, unit, quantity, cost }) => (
          <li key={stockItemId} className={cn('grid grid-cols-2 items-baseline gap-x-4 gap-y-1 px-3 py-3 not-first:border-t', cost === undefined ? 'md:grid-cols-[minmax(0,1fr)_12rem]' : 'md:grid-cols-[minmax(0,1fr)_12rem_9rem]')}>
            <p className="col-span-2 text-base leading-snug font-medium wrap-anywhere md:col-span-1">{name}</p>
            <p className="num text-[15px] md:text-right">{formatQuantity(quantity, unit)}</p>
            {cost !== undefined && <p className="num text-right text-[15px] text-muted-foreground">{formatCalculatedMoney(cost)}</p>}
          </li>
        ))}
      </ul>
    </Section>
  );
}

function Corrections({ shift: { versions }, now }: { readonly shift: ShiftDetails; readonly now: Date }) {
  const corrections = findCorrections(versions);
  if (corrections.length === 0) return undefined;
  return (
    <Section heading={texts.corrected}>
      <p className="px-3 text-[15px] text-pretty text-muted-foreground">{texts.correctedExplanation}</p>
      <ul>
        {corrections.map(({ at, previousTotal, previousReceiptCount, isSameInNumbers }) => (
          <li key={at} className="flex flex-wrap items-baseline gap-x-4 gap-y-1 px-3 py-3 text-[15px] not-first:border-t">
            <time dateTime={at} className="flex items-center gap-1.5 text-muted-foreground">
              <History aria-hidden className="size-4" />
              <span className="num">{formatMoment(at, now)}</span>
            </time>
            <p>
              {texts.before} <span className="num font-medium">{formatMoney(previousTotal)}</span>, <span className="num">{countReceipts(previousReceiptCount)}</span>
            </p>
            {isSameInNumbers && <p className="w-full text-pretty">{texts.sameNumbers}</p>}
          </li>
        ))}
      </ul>
    </Section>
  );
}
