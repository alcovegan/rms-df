import type { CSSProperties } from 'react';

import { cn } from '@/lib/utils.ts';

/** A digit of Geist takes a little more than half of its height, a sign of a currency more. */
const WIDTH_OF_SIGN = 0.6;

const SIZES = {
  /** The sum that the page is opened for. */
  large: 'text-[min(3.5rem,var(--fitting))] leading-none tracking-[-0.04em] sm:text-[min(5.25rem,var(--fitting))]',
  /** The sum of a card that stands below the one that the page is opened for. */
  card: 'text-[min(2.25rem,var(--fitting))] leading-none tracking-tight sm:text-[min(2.75rem,var(--fitting))]',
  /** One of several figures. */
  middle: 'text-[min(1.5rem,var(--fitting))] leading-tight tracking-tight sm:text-[min(1.875rem,var(--fitting))]',
} as const;

/** As large as in the prototype, and smaller if it is so long that it would break in the middle. */
export function BigNumber({ size, children }: { readonly size: keyof typeof SIZES; readonly children: string }) {
  // `cqw` is a hundredth of the width of the box around it.
  const fitting: CSSProperties & Record<'--fitting', string> = { '--fitting': `${(100 / (children.length * WIDTH_OF_SIGN)).toFixed(2)}cqw` };
  return (
    <span className="@container block w-full">
      <span style={fitting} className={cn('num block font-medium', SIZES[size])}>
        {children}
      </span>
    </span>
  );
}
