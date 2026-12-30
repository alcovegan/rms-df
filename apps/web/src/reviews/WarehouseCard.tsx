import { type ComponentType, type ReactNode, useEffect, useId, useRef } from 'react';

import { Card } from '@/components/ui/card.tsx';
import { cn } from '@/lib/utils.ts';

import type { ReviewedWarehouse, RowProps } from './reviewed-things.ts';
import { reviewTexts } from './texts.ts';

const CHECKBOX = 'size-6 shrink-0 cursor-pointer accent-foreground disabled:cursor-default';

interface WarehouseCardProps<One> {
  readonly warehouse: ReviewedWarehouse<One>;
  readonly keyOf: (one: One) => string;
  readonly Row: ComponentType<RowProps<One>>;
  /** Keys of everything that is chosen, in other warehouses too. */
  readonly chosen: ReadonlySet<string>;
  /** Keys of those that were chosen until they have changed. */
  readonly changed: readonly string[];
  readonly now: Date;
  readonly onChoose: (some: readonly One[], isChosen: boolean) => void;
}

export function WarehouseCard<One>({ warehouse: { warehouseName, venueName, worth, items }, keyOf, Row, chosen, changed, now, onChoose }: WarehouseCardProps<One>) {
  const count = items.filter((one) => chosen.has(keyOf(one))).length;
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
        {items.map((one) => {
          const key = keyOf(one);
          return <Row key={key} one={one} inWarehouse={items} isChosen={chosen.has(key)} hasChanged={changed.includes(key)} now={now} onChoose={(isChosen) => onChoose([one], isChosen)} />;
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

interface ChoiceRowProps {
  /** Of the item. */
  readonly name: string;
  readonly isChosen: boolean;
  readonly onChoose: (isChosen: boolean) => void;
  /** What is wrong, in a few words. */
  readonly figure: ReactNode;
  /** The money. Undefined if it is worth nothing. */
  readonly worth: string | undefined;
  /** Undefined unless it was chosen and has changed since. */
  readonly changedText: string | undefined;
  /** Smaller, below the name. */
  readonly details: ReactNode;
  /** After the details, each a row of its own. */
  readonly children?: ReactNode;
  /** A way to somewhere else. */
  readonly beside?: ReactNode;
}

/** The whole row chooses. Only `beside` does not: whoever wants to look must not choose by accident. */
export function ChoiceRow({ name, isChosen, onChoose, figure, worth, changedText, details, children, beside }: ChoiceRowProps) {
  const id = useId();
  return (
    <li className="flex flex-col py-1 md:flex-row md:items-start md:gap-2">
      <label className="flex min-h-11 min-w-0 grow cursor-pointer gap-3 rounded-2xl px-3 py-3 hover:bg-muted has-checked:bg-muted has-disabled:cursor-default">
        <input type="checkbox" checked={isChosen} onChange={({ target }) => onChoose(target.checked)} aria-label={name} aria-describedby={id} className={CHECKBOX} />
        <span id={id} className="grid min-w-0 grow content-start gap-x-8 gap-y-1 md:grid-cols-[minmax(0,1fr)_auto]">
          <span className="text-base leading-snug font-medium tracking-tight wrap-anywhere">{name}</span>
          <span className="flex flex-wrap items-baseline justify-between gap-x-3 text-base leading-snug md:justify-end md:gap-x-6">
            <span>{figure}</span>
            {/* On a wide screen the figures stay in their column, also beside something that is worth nothing. */}
            <span className="num ml-auto font-medium empty:max-md:hidden md:ml-0 md:min-w-28 md:text-right">{worth}</span>
          </span>
          {changedText !== undefined && (
            <span aria-live="polite" className="text-sm leading-snug font-medium text-bad md:col-span-2">
              {changedText}
            </span>
          )}
          <span className="flex flex-col gap-0.5 text-sm text-muted-foreground md:col-span-2">{details}</span>
          {children}
        </span>
      </label>
      {beside}
    </li>
  );
}
