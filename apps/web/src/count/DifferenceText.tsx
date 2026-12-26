import { ArrowDown, ArrowUp, CircleCheck, type LucideIcon } from 'lucide-react';

import { cn } from '@/lib/utils.ts';
import type { Unit } from '@/stock/units.ts';

import type { Difference } from './ask-count.ts';
import { describeDifference, type DifferenceKind } from './describe-difference.ts';

/** The words say everything, so a sign and a colour only help to find it. */
const SIGNS: Readonly<Record<DifferenceKind, { readonly Icon: LucideIcon; readonly look: string }>> = {
  shortage: { Icon: ArrowDown, look: 'text-bad' },
  surplus: { Icon: ArrowUp, look: 'text-foreground' },
  agrees: { Icon: CircleCheck, look: 'text-good' },
};

interface DifferenceTextProps {
  readonly difference: Pick<Difference, 'quantityDifference' | 'costDifference'>;
  readonly unit: Unit;
}

export function DifferenceText({ difference, unit }: DifferenceTextProps) {
  const { kind, text } = describeDifference(difference, unit);
  const { Icon, look } = SIGNS[kind];
  return (
    <span className={cn('flex min-w-0 gap-1.5 font-medium', look)}>
      <Icon aria-hidden className="mt-0.5 size-4 shrink-0" />
      <span className="min-w-0 tabular-nums">{text}</span>
    </span>
  );
}
