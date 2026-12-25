import { CircleAlert } from 'lucide-react';

import type { Shift } from './ask-shifts.ts';
import { type CostView, viewCosts } from './costs.ts';
import { formatCalculatedMoney, formatMoney, formatPercent } from './format.ts';
import { pageTexts as texts } from './texts.ts';

/** Cost and food cost of one shift in a line of the list, in words as long as there are no numbers. */
export function CostLine({ shift }: { readonly shift: Shift }) {
  const costs = viewCosts(shift.costing, shift.receiptCount);
  if (!costs) return undefined;
  if (costs.state !== 'known') return <p>{costs.state === 'calculating' ? texts.calculating : texts.unknownCost}</p>;
  return (
    <>
      <p className="flex flex-wrap justify-between gap-x-5 gap-y-0.5 sm:justify-start">
        <span>
          {texts.cost} <span className="num font-medium text-foreground">{formatCalculatedMoney(costs.cost)}</span>
        </span>
        {costs.foodCost !== null && (
          <span>
            {texts.foodCost} <span className="num font-medium text-foreground">{formatPercent(costs.foodCost)}</span>
          </span>
        )}
      </p>
      <IncompleteNote costs={costs} />
    </>
  );
}

interface IncompleteNoteProps {
  readonly costs: CostView & { readonly state: 'known' };
  /** Why the rest has no cost, where that is known. */
  readonly reason?: string | undefined;
}

/** A food cost of a part of the revenue looks better than it is, so the rest is always named. */
export function IncompleteNote({ costs, reason }: IncompleteNoteProps) {
  if (costs.revenueWithoutCost === undefined) return undefined;
  return (
    <p className="flex gap-1.5">
      <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
      <span className="min-w-0 text-pretty wrap-anywhere">
        {texts.incomplete} <span className="num">{formatMoney(costs.revenueWithoutCost)}</span>
        {reason !== undefined && `. ${reason}.`}
      </span>
    </p>
  );
}
