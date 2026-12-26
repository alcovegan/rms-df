import { cn } from '@/lib/utils.ts';

import type { ChartDay } from './ask-morning.ts';
import { centreOf, createScale, findStretches } from './chart-geometry.ts';

const WIDTH = 112;
const HEIGHT = 36;
const PLOT = { width: WIDTH, top: 4, height: HEIGHT - 8 };

/** The way of the food cost in a row of the list. Its numbers stand on the page of the venue, so nobody reads it aloud. */
export function Spark({ days, isAbove }: { readonly days: readonly ChartDay[]; readonly isAbove: boolean }) {
  const points = days.map(({ foodCost }) => ({ value: foodCost === null ? undefined : Number(foodCost) }));
  const known = points.flatMap(({ value }) => value ?? []);
  if (known.length === 0) return undefined;
  const scale = createScale(known, false, PLOT);
  const at = (index: number): string => `${centreOf(index, points.length, WIDTH)},${scale(points[index]?.value ?? 0)}`;
  const last = points.findLastIndex(({ value }) => value !== undefined);
  return (
    <svg width={WIDTH} height={HEIGHT} aria-hidden className={cn('block overflow-visible', isAbove ? 'text-bad-mark' : 'text-series-mid')}>
      <path
        d={findStretches(points)
          .map(({ days: places }) => `M${places.map(at).join('L')}`)
          .join('')}
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      <circle cx={centreOf(last, points.length, WIDTH)} cy={scale(points[last]?.value ?? 0)} r={3.5} fill="currentColor" />
    </svg>
  );
}
