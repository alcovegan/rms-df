import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

import { Card } from '@/components/ui/card.tsx';

interface InfoCardProps {
  readonly Icon: LucideIcon;
  readonly children: ReactNode;
}

/** Something that a person should know. Nothing is wrong. */
export function InfoCard({ Icon, children }: InfoCardProps) {
  return (
    <Card className="flex-row items-start gap-3 p-4 text-[15px] leading-snug shadow-card ring-0 sm:p-5">
      <Icon aria-hidden className="mt-0.5 size-5 shrink-0" />
      <div className="min-w-0 text-pretty wrap-anywhere">{children}</div>
    </Card>
  );
}
