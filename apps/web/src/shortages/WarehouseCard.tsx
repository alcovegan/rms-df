import { Info } from 'lucide-react';
import { useEffect, useId, useRef } from 'react';

import { countAddress } from '@/addresses.ts';
import { AppLink } from '@/components/AppLink.tsx';
import { Card } from '@/components/ui/card.tsx';
import { formatDayAndTime } from '@/lib/format.ts';
import { cn } from '@/lib/utils.ts';
import { formatQuantity } from '@/stock/format.ts';

import type { Shortage, WarehouseShortages } from './ask-shortages.ts';
import { keyOf } from './chosen-shortages.ts';
import { describeCounts, describeHints, describePeriod, describeWorth } from './describe-shortage.ts';
import { listTexts as texts, shortageTexts } from './texts.ts';

const CHECKBOX = 'size-6 shrink-0 cursor-pointer accent-foreground disabled:cursor-default';

interface WarehouseCardProps {
  readonly warehouse: WarehouseShortages;
  /** Keys of everything that is chosen, in other warehouses too. */
  readonly chosen: readonly string[];
  /** Keys of those that were chosen until their quantity has changed. */
  readonly changed: readonly string[];
  readonly now: Date;
  readonly onChoose: (shortages: readonly Shortage[], isChosen: boolean) => void;
}

export function WarehouseCard({ warehouse: { warehouseName, venueName, cost, items }, chosen, changed, now, onChoose }: WarehouseCardProps) {
  const keys = items.map(keyOf);
  const count = keys.filter((key) => chosen.includes(key)).length;
  const worth = describeWorth(cost);
  return (
    <Card className="gap-0 px-2 py-4 text-[15px] leading-snug shadow-card ring-0 sm:px-3 sm:py-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 px-3">
        {/* The sum stands beside the venue: on a phone the first product has to be seen without scrolling. */}
        <h2 className={cn('min-w-0 text-lg leading-snug font-medium tracking-tight wrap-anywhere', venueName !== null && 'w-full')}>{warehouseName}</h2>
        {venueName !== null && <p className="min-w-0 text-muted-foreground wrap-anywhere">{venueName}</p>}
        {worth !== undefined && <p className="num ml-auto text-lg leading-snug font-medium tracking-tight">{worth}</p>}
      </div>
      {items.length > 1 && <ChooseAll state={count === 0 ? 'none' : count < items.length ? 'some' : 'all'} onChoose={(isChosen) => onChoose(items, isChosen)} />}
      <ul className={cn('divide-y', items.length > 1 ? 'border-t' : 'mt-2')}>
        {items.map((shortage) => {
          const key = keyOf(shortage);
          return <ShortageRow key={key} shortage={shortage} inWarehouse={items} isChosen={chosen.includes(key)} hasChanged={changed.includes(key)} now={now} onChoose={(isChosen) => onChoose([shortage], isChosen)} />;
        })}
      </ul>
    </Card>
  );
}

interface ChooseAllProps {
  readonly state: 'none' | 'some' | 'all';
  readonly onChoose: (isChosen: boolean) => void;
}

function ChooseAll({ state, onChoose }: ChooseAllProps) {
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (box.current) box.current.indeterminate = state === 'some';
  }, [state]);
  return (
    <label className="mt-1 flex min-h-12 cursor-pointer items-center gap-3 self-start rounded-2xl px-3 font-medium hover:bg-muted has-disabled:cursor-default has-disabled:hover:bg-transparent">
      <input ref={box} type="checkbox" checked={state === 'all'} onChange={({ target }) => onChoose(target.checked)} className={CHECKBOX} />
      {texts.chooseAll}
    </label>
  );
}

interface ShortageRowProps {
  readonly shortage: Shortage;
  /** Everything that is missing there. */
  readonly inWarehouse: readonly Shortage[];
  readonly isChosen: boolean;
  /** It was chosen, and then its quantity has changed. */
  readonly hasChanged: boolean;
  readonly now: Date;
  readonly onChoose: (isChosen: boolean) => void;
}

/** The whole row chooses. Only the way to the count is beside it: whoever wants to look must not choose by accident. */
function ShortageRow({ shortage, inWarehouse, isChosen, hasChanged, now, onChoose }: ShortageRowProps) {
  const id = useId();
  const { countId, name, unit, quantity, cost, countedAt, userName } = shortage;
  const worth = describeWorth(cost);
  const hints = [describeCounts(shortage) ?? [], describeHints(shortage, inWarehouse, now)].flat();
  return (
    <li className="flex flex-col py-1 md:flex-row md:items-start md:gap-2">
      <label className="flex min-h-11 min-w-0 grow cursor-pointer gap-3 rounded-2xl px-3 py-3 hover:bg-muted has-checked:bg-muted has-disabled:cursor-default">
        <input type="checkbox" checked={isChosen} onChange={({ target }) => onChoose(target.checked)} aria-label={name} aria-describedby={id} className={CHECKBOX} />
        <span id={id} className="grid min-w-0 grow content-start gap-x-8 gap-y-1 md:grid-cols-[minmax(0,1fr)_auto]">
          <span className="text-base leading-snug font-medium tracking-tight wrap-anywhere">{name}</span>
          <span className="flex flex-wrap items-baseline justify-between gap-x-3 text-base leading-snug md:justify-end md:gap-x-6">
            <span>
              {shortageTexts.missing} <span className="num font-medium">{formatQuantity(quantity, unit)}</span>
            </span>
            {/* On a wide screen the quantities stay in their column, also beside something that is worth nothing. */}
            <span className="num ml-auto font-medium empty:max-md:hidden md:ml-0 md:min-w-28 md:text-right">{worth}</span>
          </span>
          {hasChanged && (
            <span aria-live="polite" className="text-sm leading-snug font-medium text-bad md:col-span-2">
              {texts.quantityChanged}
            </span>
          )}
          <span className="flex flex-col gap-0.5 text-sm text-muted-foreground md:col-span-2">
            <span>{describePeriod(shortage, now)}</span>
            <span className="wrap-anywhere">
              {texts.counted} {formatDayAndTime(countedAt, now)}, {userName}
            </span>
          </span>
          {hints.map((hint) => (
            <span key={hint} className="mt-1 flex gap-2 text-sm leading-snug md:col-span-2">
              <Info aria-hidden className="mt-0.5 size-4 shrink-0" />
              <span className="min-w-0 wrap-anywhere">{hint}</span>
            </span>
          ))}
        </span>
      </label>
      <AppLink href={countAddress(countId)} className="ml-12 inline-flex min-h-11 shrink-0 items-center self-start font-medium underline underline-offset-4 md:mx-3">
        {texts.openResult}
      </AppLink>
    </li>
  );
}
