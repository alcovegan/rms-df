import { Info } from 'lucide-react';

import { countAddress } from '@/addresses.ts';
import { AppLink } from '@/components/AppLink.tsx';
import { formatDayAndTime } from '@/lib/format.ts';
import { ChoiceRow } from '@/reviews/ChoiceRow.tsx';
import type { RowProps } from '@/reviews/reviewed-things.ts';
import { describeWorth } from '@/reviews/worth.ts';
import { formatQuantity } from '@/stock/format.ts';

import type { Shortage } from './ask-shortages.ts';
import { describeCounts, describeHints, describePeriod } from './describe-shortage.ts';
import { listTexts as texts, shortageTexts } from './texts.ts';

export function ShortageRow({ one: shortage, inWarehouse, isChosen, hasChanged, now, onChoose }: RowProps<Shortage>) {
  const { countId, name, unit, quantity, cost, countedAt, userName } = shortage;
  const hints = [describeCounts(shortage) ?? [], describeHints(shortage, inWarehouse, now)].flat();
  return (
    <ChoiceRow
      name={name}
      isChosen={isChosen}
      onChoose={onChoose}
      figure={
        <>
          {shortageTexts.missing} <span className="num font-medium">{formatQuantity(quantity, unit)}</span>
        </>
      }
      worth={describeWorth(cost)}
      changedText={hasChanged ? texts.quantityChanged : undefined}
      details={
        <>
          <span>{describePeriod(shortage, now)}</span>
          <span className="wrap-anywhere">
            {texts.counted} {formatDayAndTime(countedAt, now)}, {userName}
          </span>
        </>
      }
      beside={
        <AppLink href={countAddress(countId)} className="ml-12 inline-flex min-h-11 shrink-0 items-center self-start font-medium underline underline-offset-4 md:mx-3">
          {texts.openResult}
        </AppLink>
      }
    >
      {hints.map((hint) => (
        <span key={hint} className="mt-1 flex gap-2 text-sm leading-snug md:col-span-2">
          <Info aria-hidden className="mt-0.5 size-4 shrink-0" />
          <span className="min-w-0 wrap-anywhere">{hint}</span>
        </span>
      ))}
    </ChoiceRow>
  );
}
