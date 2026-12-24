import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

import { Card } from '@/components/ui/card.tsx';

interface EmptyCardProps {
  readonly Icon: LucideIcon;
  readonly heading: string;
  readonly children: ReactNode;
}

/** Nothing to show yet, and why. */
export function EmptyCard({ Icon, heading, children }: EmptyCardProps) {
  return (
    <Card className="items-center gap-4 px-6 py-14 text-center shadow-card ring-0 sm:py-20">
      <span className="flex size-14 items-center justify-center rounded-full bg-muted text-muted-foreground">
        <Icon aria-hidden className="size-6" />
      </span>
      <div className="flex max-w-sm flex-col gap-1.5">
        <h2 className="text-xl font-medium tracking-tight">{heading}</h2>
        <p className="text-base text-pretty text-muted-foreground">{children}</p>
      </div>
    </Card>
  );
}
