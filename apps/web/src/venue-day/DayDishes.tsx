import { CircleHelp } from 'lucide-react';
import { type ReactNode, useCallback, useState } from 'react';

import { NEW_RECIPE_ADDRESS, OPENING_ADDRESS } from '@/addresses.ts';
import { AppLink } from '@/components/AppLink.tsx';
import { formatCalculatedMoney, formatMoney, formatPercent, formatPortions } from '@/lib/format.ts';
import { formatSignedMoney } from '@/lib/signed-format.ts';
import { type Memory, useQuestion } from '@/lib/use-question.ts';
import { cn } from '@/lib/utils.ts';
import { signOfMoney } from '@/morning/numbers.ts';
import { describeProblem } from '@/shifts/cost-reason.ts';
import { useWhoSolves } from '@/shifts/use-who-solves.ts';

import { askDishSales, type DayDish, type DishSales, type VenueDay } from './ask-venue-day.ts';
import { formatSaleTime } from './format.ts';
import { Openable } from './Openable.tsx';
import { Section } from './Section.tsx';
import { dayTexts as texts } from './texts.ts';

/** Sales of a day that is over change rarely, and there may be hundreds of them. */
const PAUSE_OF_SALES_MS = 15_000;

export function DayDishes({ day }: { readonly day: VenueDay }) {
  return (
    <Section heading={texts.dishes} explanation={texts.dishesAdvice}>
      <ul>
        {day.dishes.map((dish) => (
          <Openable key={JSON.stringify([dish.dishCode, dish.dishName])} row={<DishFigures dish={dish} />} below={dish.problem !== null && <Problem dish={dish} venueId={day.venue.id} />}>
            {() => <Sales venueId={day.venue.id} day={day.day} dish={dish} hasSeveralShifts={day.shifts.length > 1} />}
          </Openable>
        ))}
      </ul>
    </Section>
  );
}

/**
 * The numbers stand in pairs below the dish, on a tablet in one line, on a wide screen beside it. Sums of tens of millions fit
 * into their columns, also where the letters are a little wider.
 */
function DishFigures({ dish: { dishName, quantity, sum, cost, foodCost, overspend } }: { readonly dish: DayDish }) {
  return (
    <span className="grid grid-cols-2 items-baseline gap-x-4 gap-y-1.5 md:grid-cols-[6.5rem_minmax(0,1.3fr)_minmax(0,1.3fr)_4rem_minmax(0,1.2fr)] lg:grid-cols-[minmax(0,1fr)_7rem_8.5rem_7.5rem_4.5rem_7.5rem]">
      <span className="col-span-2 text-base leading-snug font-medium wrap-anywhere md:col-span-5 lg:col-span-1">{dishName ?? texts.nameless}</span>
      <span className="num text-muted-foreground lg:text-right">{formatPortions(quantity)}</span>
      <span className="num text-right text-base font-medium wrap-anywhere whitespace-normal">{formatMoney(sum)}</span>
      {cost !== null && <Named name={texts.cost}>{formatCalculatedMoney(cost)}</Named>}
      {foodCost !== null && (
        <Named name={texts.foodCost} isRight>
          {formatPercent(foodCost)}
        </Named>
      )}
      {overspend !== null && (
        <Named name={texts.overspend} isRight={foodCost === null} className={cn(signOfMoney(overspend) > 0 ? 'text-bad' : 'text-good')}>
          {formatSignedMoney(overspend)}
        </Named>
      )}
    </span>
  );
}

interface NamedProps {
  readonly name: string;
  /** On a phone it is the second one of a pair. */
  readonly isRight?: boolean;
  readonly className?: string;
  readonly children: ReactNode;
}

function Named({ name, isRight = false, className, children }: NamedProps) {
  return (
    <span className={cn('min-w-0 md:text-right', isRight && 'text-right')}>
      <span className="block text-sm text-muted-foreground">{name}</span>
      <span className={cn('num font-medium wrap-anywhere whitespace-normal', className)}>{children}</span>
    </span>
  );
}

/** Why nobody knows what the dish has cost, and what to do about it. */
function Problem({ dish: { problem, dishCode, missing }, venueId }: { readonly dish: DayDish; readonly venueId: string }) {
  const who = useWhoSolves(venueId);
  if (problem === null) return undefined;
  const { name, advice } = describeProblem(problem, missing, who(problem));
  return (
    <div className="mx-3 mb-3 flex flex-col gap-1.5 rounded-2xl bg-muted p-3">
      <p className="flex items-start gap-1.5 font-medium">
        <CircleHelp aria-hidden className="mt-0.5 size-4 shrink-0" />
        <span className="min-w-0 wrap-anywhere">
          {name}
          {problem === 'unmatched' && dishCode !== null && (
            <span className="font-normal text-muted-foreground">
              , {texts.code} {dishCode}
            </span>
          )}
        </span>
      </p>
      <p className="text-muted-foreground">
        {advice} {problem === 'no_price_yet' && texts.partlyKnown}
      </p>
      {problem === 'no_recipe' && (
        <AppLink href={NEW_RECIPE_ADDRESS} className="-mb-2 flex min-h-11 items-center self-start font-medium underline underline-offset-4">
          {texts.writeRecipe}
        </AppLink>
      )}
      {problem === 'no_price_yet' && (
        <AppLink href={OPENING_ADDRESS} where={venueId} className="-mb-2 flex min-h-11 items-center self-start font-medium underline underline-offset-4">
          {texts.enterOpening}
        </AppLink>
      )}
    </div>
  );
}

interface SalesProps {
  readonly venueId: string;
  readonly day: string;
  readonly dish: DayDish;
  /** Then it matters which one it was. */
  readonly hasSeveralShifts: boolean;
}

/** Asks only as long as the dish is open. */
function Sales({ venueId, day, dish: { dishCode, dishName }, hasSeveralShifts }: SalesProps) {
  const [memory] = useState<Memory<DishSales>>(() => ({ data: undefined }));
  const ask = useCallback(() => askDishSales(fetch, venueId, day, { dishCode, dishName }), [venueId, day, dishCode, dishName]);
  const { state, data } = useQuestion(memory, ask, PAUSE_OF_SALES_MS);
  if (!data) return <p className="py-2 text-muted-foreground">{state === 'loading' ? texts.salesLoading : texts.salesFailed}</p>;
  const { count, sales } = data;
  const hasSeveralCosts = sales.filter(({ cost }) => cost !== null).length > 1;
  return (
    <>
      <ul>
        {sales.map(({ shiftId, shiftNumber, soldAt, receiptNumbers, quantity, sum, cost }) => (
          <li key={`${shiftId} ${soldAt}`} className="grid grid-cols-2 items-baseline gap-x-4 gap-y-0.5 py-2.5 not-first:border-t lg:grid-cols-[minmax(0,1fr)_7rem_7.5rem_14rem]">
            <span className="min-w-0 wrap-anywhere max-lg:col-span-2">
              <span className="num font-medium">{formatSaleTime(soldAt, day)}</span>
              {receiptNumbers.length > 0 && `, ${receiptNumbers.length === 1 ? texts.receipt : texts.receipts} ${receiptNumbers.join(', ')}`}
              {hasSeveralShifts && `, ${texts.shift} ${shiftNumber}`}
            </span>
            <span className="num text-muted-foreground lg:text-right">{formatPortions(quantity)}</span>
            <span className="num text-right font-medium">{formatMoney(sum)}</span>
            {cost !== null && (
              <span className="col-span-2 text-right lg:col-span-1">
                <span className="text-sm text-muted-foreground">{texts.cost}</span> <span className="num">{formatCalculatedMoney(cost)}</span>
              </span>
            )}
          </li>
        ))}
      </ul>
      {hasSeveralCosts && <p className="border-t py-2.5 text-muted-foreground">{texts.roundedSales}</p>}
      {count > sales.length && (
        <p className="border-t py-2.5 text-muted-foreground">
          {texts.lastSales} <span className="num">{sales.length}</span> {texts.outOf} <span className="num">{count}</span>.
        </p>
      )}
    </>
  );
}
