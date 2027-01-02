import { type ComponentType, useEffect, useRef } from 'react';

import { Card } from '@/components/ui/card.tsx';
import { cn } from '@/lib/utils.ts';

import { CHECKBOX } from './checkbox-look.ts';
import { listPlace } from './place.ts';
import type { ReviewedWarehouse, RowProps } from './reviewed-things.ts';
import { reviewTexts } from './texts.ts';

interface WarehouseCardProps<One> {
  readonly warehouse: ReviewedWarehouse<One>;
  readonly keyOf: (one: One) => string;
  readonly Row: ComponentType<RowProps<One>>;
  /** Keys of everything that is chosen, in other warehouses too. */
  readonly chosen: ReadonlySet<string>;
  /** Keys of those that were chosen until they have changed. */
  readonly changed: readonly string[];
  readonly now: Date;
  /** Undefined for somebody who may only look. */
  readonly onChoose: ((some: readonly One[], isChosen: boolean) => void) | undefined;
}

export function WarehouseCard<One>({ warehouse: { warehouseName, venueName, cityName, worth, items }, keyOf, Row, chosen, changed, now, onChoose }: WarehouseCardProps<One>) {
  const around = listPlace(venueName, cityName);
  const count = items.filter((one) => chosen.has(keyOf(one))).length;
  return (
    <Card className="gap-0 px-2 py-4 text-[15px] leading-snug shadow-card ring-0 sm:px-3 sm:py-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 px-3">
        {/* The sum stands beside the venue: on a phone the first product has to be seen without scrolling. */}
        <h2 className={cn('min-w-0 text-lg leading-snug font-medium tracking-tight wrap-anywhere', around !== '' && 'w-full')}>{warehouseName}</h2>
        {around !== '' && <p className="min-w-0 text-muted-foreground wrap-anywhere">{around}</p>}
        {worth !== undefined && <p className="num ml-auto text-lg leading-snug font-medium tracking-tight">{worth}</p>}
      </div>
      {items.length > 1 && onChoose && <ChooseAll state={count === 0 ? 'none' : count < items.length ? 'some' : 'all'} onChoose={(isChosen) => onChoose(items, isChosen)} />}
      <ul className={cn('divide-y', items.length > 1 && onChoose ? 'border-t' : 'mt-2')}>
        {items.map((one) => {
          const key = keyOf(one);
          return <Row key={key} one={one} inWarehouse={items} isChosen={chosen.has(key)} hasChanged={changed.includes(key)} now={now} onChoose={onChoose && ((isChosen) => onChoose([one], isChosen))} />;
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
      {reviewTexts.chooseAll}
    </label>
  );
}
