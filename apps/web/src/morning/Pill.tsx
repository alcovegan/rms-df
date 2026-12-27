import type { ReactNode } from 'react';

import { cn } from '@/lib/utils.ts';

const LOOKS = { good: 'bg-good-soft text-good', bad: 'bg-bad-soft text-bad', calm: 'bg-muted text-foreground' } as const;

interface PillProps {
  readonly look: keyof typeof LOOKS;
  readonly className?: string;
  readonly children: ReactNode;
}

export function Pill({ look, className, children }: PillProps) {
  return <span className={cn('num inline-flex min-h-7 items-center gap-1 rounded-full px-2.5 text-sm font-medium', LOOKS[look], className)}>{children}</span>;
}
