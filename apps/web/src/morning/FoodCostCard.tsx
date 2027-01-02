import { CircleAlert } from 'lucide-react';

import { formatMoney, formatPercent, formatPlainPercent } from '@/lib/format.ts';
import { useOpening } from '@/use-opens.ts';

import type { Morning } from './ask-morning.ts';
import { DailyChart, hasValues } from './DailyChart.tsx';
import { DeviationPill } from './DeviationPill.tsx';
import { findMissingPart, signOfMoney } from './numbers.ts';
import { Pill } from './Pill.tsx';
import { explainUnknownCosts } from './explain-costs.ts';
import { ReasonList } from './ReasonList.tsx';
import { StatCard } from './StatCard.tsx';
import { foodCostTexts as texts } from './texts.ts';

const CHART_HEIGHT = 144;

/** The number, or the word that stands in its place, and why it does. */
function describeValue({ group: { shiftCount, state, foodCost, revenue, cost }, unassigned }: Morning): { readonly value: string; readonly isWord: boolean; readonly why?: string } {
  if (foodCost !== null) return { value: formatPercent(foodCost), isWord: false };
  if (shiftCount === 0) return { value: unassigned.shiftCount > 0 ? texts.unassigned : texts.noShift, isWord: true };
  if (state === 'calculating') return { value: texts.calculating, isWord: true };
  const hasNoRevenue = cost !== null && revenue !== null && signOfMoney(revenue) <= 0;
  return { value: texts.unknown, isWord: true, why: hasNoRevenue ? texts.noRevenue : texts.unknownWhy };
}

export function FoodCostCard({ morning, now }: { readonly morning: Morning; readonly now: Date }) {
  const openingOf = useOpening();
  const { group, venues, days } = morning;
  const { foodCost, deviation, target, revenueWithoutCost } = group;
  const { value, isWord, why } = describeValue(morning);
  const missing = foodCost === null ? undefined : findMissingPart(revenueWithoutCost);
  const isAnyPlanned = venues.some((venue) => venue.shiftCount > 0 && venue.target !== null);
  return (
    <StatCard
      heading={texts.heading}
      pill={missing === undefined ? deviation !== null && <DeviationPill deviation={deviation} /> : <Pill look="calm">{texts.incomplete}</Pill>}
      value={value}
      isWord={isWord}
      chart={hasValues('foodCost', days) && <DailyChart kind="foodCost" days={days} height={CHART_HEIGHT} now={now} />}
    >
      {why !== undefined && <p className="text-muted-foreground">{why}</p>}
      {(foodCost !== null || target !== null) && (
        <p className="text-muted-foreground">
          {target === null ? (
            isAnyPlanned ? (
              texts.noCommonTarget
            ) : (
              texts.noTarget
            )
          ) : (
            <>
              {texts.target} <span className="num">{formatPlainPercent(target)}</span>
            </>
          )}
        </p>
      )}
      {missing !== undefined && (
        <div className="flex gap-2 rounded-2xl bg-muted p-3.5">
          <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
          <div className="flex min-w-0 flex-col gap-2">
            <p>
              {texts.withoutCost} <span className="num font-medium">{formatMoney(missing)}</span>
            </p>
            <ReasonList reasons={explainUnknownCosts(venues.flatMap(({ unknownCosts }) => unknownCosts), openingOf, venues)} />
          </div>
        </div>
      )}
    </StatCard>
  );
}
