import type { ReactNode } from 'react';

import { Card } from '@/components/ui/card.tsx';

interface SectionProps {
  readonly heading: string;
  readonly explanation?: ReactNode;
  readonly children: ReactNode;
}

/** A part of the page with a list in it. */
export function Section({ heading, explanation, children }: SectionProps) {
  return (
    <Card className="gap-1 px-2 py-4 text-[15px] leading-snug shadow-card ring-0 sm:px-3 sm:py-5">
      <h2 className="px-3 text-lg leading-snug font-medium tracking-tight">{heading}</h2>
      {explanation && <p className="px-3 pb-1 text-muted-foreground">{explanation}</p>}
      {children}
    </Card>
  );
}
