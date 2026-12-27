import { ArrowDownRight, ArrowUpRight } from 'lucide-react';

import type { ExactNumber } from '@/lib/exact-number.ts';
import { formatPoints } from '@/lib/signed-format.ts';

import { signOfPercent } from './numbers.ts';
import { Pill } from './Pill.tsx';

/** How far the food cost is from the target. Above it is bad: the sign and the arrow say so without a colour too. */
export function DeviationPill({ deviation }: { readonly deviation: ExactNumber }) {
  const sign = signOfPercent(deviation);
  const Icon = sign > 0 ? ArrowUpRight : ArrowDownRight;
  return (
    <Pill look={sign > 0 ? 'bad' : 'good'}>
      {sign !== 0 && <Icon aria-hidden className="size-4" />}
      {formatPoints(deviation)}
    </Pill>
  );
}
