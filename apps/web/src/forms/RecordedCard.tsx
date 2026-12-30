import { CircleCheck } from 'lucide-react';
import { type ReactNode, useEffect, useRef } from 'react';

import { Card } from '@/components/ui/card.tsx';

interface RecordedCardProps {
  readonly heading: string;
  readonly children?: ReactNode;
  /** A card of its own between this one and the actions. */
  readonly more?: ReactNode;
  /** Where to go from here. */
  readonly actions: ReactNode;
}

/** It is done. Takes the focus: the form that had it is gone. */
export function RecordedCard({ heading, children, more, actions }: RecordedCardProps) {
  const headingElement = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    window.scrollTo(0, 0);
    headingElement.current?.focus({ preventScroll: true });
  }, []);

  return (
    <>
      <Card className="gap-5 bg-hero p-5 text-hero-foreground ring-0 sm:p-6">
        <div className="flex items-center gap-3">
          <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-hero-foreground text-hero">
            <CircleCheck aria-hidden className="size-5" />
          </span>
          <h2 ref={headingElement} tabIndex={-1} className="min-w-0 text-xl leading-snug font-medium tracking-tight wrap-anywhere outline-none">
            {heading}
          </h2>
        </div>
        {children}
      </Card>
      {more}
      <div className="flex flex-col gap-2 sm:flex-row">{actions}</div>
    </>
  );
}

/** Items of the stock below each other, on a wide screen side by side. */
export function RecordedItems({ children }: { readonly children: ReactNode }) {
  return <ul className="grid gap-x-10 gap-y-4 md:grid-cols-2">{children}</ul>;
}

interface RecordedItemProps {
  readonly name: string;
  /** Pairs of `RecordedValue`. */
  readonly children: ReactNode;
  /** What the values alone would not tell. */
  readonly note?: string | undefined;
}

export function RecordedItem({ name, children, note }: RecordedItemProps) {
  return (
    <li className="flex flex-col gap-2 border-t border-current/15 pt-4">
      <p className="text-base leading-snug font-medium wrap-anywhere">{name}</p>
      <dl className="flex flex-wrap gap-x-6 gap-y-2">{children}</dl>
      {note !== undefined && <p className="text-[15px] leading-snug text-pretty">{note}</p>}
    </li>
  );
}

export function RecordedValue({ name, value }: { readonly name: string; readonly value: string }) {
  return (
    <div>
      <dt className="text-sm">{name}</dt>
      <dd className="num text-[17px] font-medium">{value}</dd>
    </div>
  );
}
