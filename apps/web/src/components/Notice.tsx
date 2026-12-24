import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

import { Card } from '@/components/ui/card.tsx';

interface NoticeProps {
  readonly Icon: LucideIcon;
  readonly heading: string;
  readonly children: ReactNode;
}

/** What is wrong and what to do about it. */
export function Notice({ Icon, heading, children }: NoticeProps) {
  return (
    <Card className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-4 gap-y-3 bg-bad-soft p-5 text-foreground ring-0 sm:gap-y-1 sm:p-6">
      <span className="flex size-11 items-center justify-center rounded-full bg-bad text-bad-soft sm:row-span-2 sm:self-start">
        <Icon aria-hidden className="size-5" />
      </span>
      <h2 className="text-lg leading-snug font-medium tracking-tight">{heading}</h2>
      <div className="col-span-2 text-[15px] leading-relaxed text-pretty sm:col-span-1">{children}</div>
    </Card>
  );
}
