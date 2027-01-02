import { type ReactNode, useId } from 'react';

import { cn } from '@/lib/utils.ts';

import { CHECKBOX } from './checkbox-look.ts';

interface ChoiceRowProps {
  /** Of the item. */
  readonly name: string;
  readonly isChosen: boolean;
  /** Undefined for somebody who may only look: then there is nothing to choose. */
  readonly onChoose: ((isChosen: boolean) => void) | undefined;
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
  const content = (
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
  );
  return (
    <li className={cn('flex flex-col py-1 md:flex-row md:items-start md:gap-2', !onChoose && '[&>a]:ml-3')}>
      {onChoose ? (
        <label className="flex min-h-11 min-w-0 grow cursor-pointer gap-3 rounded-2xl px-3 py-3 hover:bg-muted has-checked:bg-muted has-disabled:cursor-default">
          <input type="checkbox" checked={isChosen} onChange={({ target }) => onChoose(target.checked)} aria-label={name} aria-describedby={id} className={CHECKBOX} />
          {content}
        </label>
      ) : (
        <div className="flex min-w-0 grow px-3 py-3">{content}</div>
      )}
      {beside}
    </li>
  );
}
