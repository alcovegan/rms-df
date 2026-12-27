import type { ReactNode } from 'react';

import { Card } from '@/components/ui/card.tsx';
import { cn } from '@/lib/utils.ts';

interface StatCardProps {
  readonly heading: string;
  /** Beside the heading: what the number is compared with. */
  readonly pill?: ReactNode;
  readonly value: string;
  /** A word stands there instead of a number, and it is smaller. */
  readonly isWord?: boolean;
  readonly children: ReactNode;
  readonly chart?: ReactNode;
}

/** One figure of yesterday with what belongs to it and its last 28 days. */
export function StatCard({ heading, pill, value, isWord = false, children, chart }: StatCardProps) {
  return (
    <Card className="gap-0 p-5 text-[15px] leading-snug shadow-card ring-0 sm:p-7">
      <div className="flex min-h-7 flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <h2 className="text-[17px] font-medium tracking-tight">{heading}</h2>
        {pill}
      </div>
      <p className={cn('mt-2 font-medium tracking-tight', isWord ? 'text-2xl leading-tight' : 'num text-[clamp(1.75rem,10vw,2.75rem)] leading-none wrap-anywhere whitespace-normal')}>{value}</p>
      <div className="mt-2.5 flex flex-col gap-3">{children}</div>
      {/* Two cards side by side: both charts stand on one line, however much text there is above them. */}
      {chart && <div className="mt-auto pt-6">{chart}</div>}
    </Card>
  );
}
