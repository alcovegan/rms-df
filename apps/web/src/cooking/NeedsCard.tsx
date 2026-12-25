import { CircleAlert } from 'lucide-react';

import { RECEIPT_ADDRESS } from '@/addresses.ts';
import { AppLink } from '@/components/AppLink.tsx';
import { Card } from '@/components/ui/card.tsx';
import { secondButton } from '@/lib/button-look.ts';
import { formatCalendarDay } from '@/lib/format.ts';
import { cn } from '@/lib/utils.ts';
import type { Recipe } from '@/recipes/ask-preparations.ts';
import { toExactNumber } from '@/stock/entered-document.ts';
import { formatQuantity } from '@/stock/format.ts';
import type { Unit } from '@/stock/units.ts';

import type { Need } from './entered-cooking.ts';
import { describeLack } from './lack.ts';
import { cookingTexts as texts } from './texts.ts';

interface NeedsCardProps {
  readonly recipe: Recipe;
  /** Of the preparation. */
  readonly unit: Unit;
  readonly today: string;
  readonly needs: readonly Need[];
  /** The server is away, so the stock may have changed since. */
  readonly isStockOutdated: boolean;
}

/** What the cooking will take, before anything is sent. */
export function NeedsCard({ recipe, unit, today, needs, isStockOutdated }: NeedsCardProps) {
  const isQuantityKnown = needs.some(({ needed }) => needed);
  const isStockKnown = needs.some(({ available }) => available);
  return (
    <Card className="gap-3 p-4 shadow-card ring-0 sm:p-5">
      <div className="flex flex-col gap-1 px-1">
        <h2 className="text-lg leading-snug font-medium tracking-tight">{texts.willTake}</h2>
        <p className="text-[15px] text-pretty text-muted-foreground">
          {texts.bySince} <span className="num">{formatCalendarDay(recipe.validFrom, today)}</span>, {texts.forOutput}{' '}
          <span className="num">{formatQuantity(recipe.output, unit)}</span>.{!isQuantityKnown && ` ${texts.enterMade}`}
          {!isStockKnown && ` ${texts.chooseWarehouseFirst}`}
          {isStockOutdated && ` ${texts.olderStock}`}
        </p>
      </div>
      <ul className="flex flex-col">
        {needs.map((need) => (
          <NeedRow key={need.stockItemId} need={need} />
        ))}
      </ul>
      {needs.some(({ isLacking }) => isLacking) && (
        <div className="flex flex-col gap-3 px-1 md:flex-row md:items-center md:justify-between md:gap-6">
          <p className="max-w-prose text-[15px] leading-snug text-pretty">{texts.lackingAdvice}</p>
          <AppLink href={RECEIPT_ADDRESS} className={secondButton}>
            {texts.receive}
          </AppLink>
        </div>
      )}
    </Card>
  );
}

function NeedRow({ need: { name, unit, needed, available, isLacking } }: { readonly need: Need }) {
  return (
    <li
      className={cn(
        'grid grid-cols-2 gap-x-4 gap-y-1 border-t px-1 py-3 text-[15px] md:grid-cols-[minmax(0,1fr)_12rem_12rem] md:items-baseline',
        isLacking && '-mx-2 my-0.5 rounded-2xl border-transparent bg-bad-soft px-3',
      )}
    >
      <p className="col-span-2 leading-snug font-medium wrap-anywhere md:col-span-1">
        {name}
        {isLacking && (
          <span className="ml-2 inline-flex items-baseline gap-1 text-sm font-medium whitespace-nowrap text-bad">
            <CircleAlert aria-hidden className="size-4 shrink-0 self-center" />
            {needed && available && describeLack({ needed: toExactNumber(needed), available: toExactNumber(available), unit })}
          </span>
        )}
      </p>
      <Amount name={texts.needed} value={needed && formatQuantity(toExactNumber(needed), unit)} />
      <Amount name={texts.available} value={available && formatQuantity(toExactNumber(available), unit)} />
    </li>
  );
}

function Amount({ name, value }: { readonly name: string; readonly value: string | undefined }) {
  return (
    <p className="flex flex-wrap items-baseline gap-x-1.5 md:justify-end">
      <span className="text-muted-foreground">{name}</span>
      <span className="num font-medium">{value ?? '—'}</span>
    </p>
  );
}
