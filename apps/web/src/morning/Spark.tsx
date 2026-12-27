import { cn } from '@/lib/utils.ts';

import type { ChartDay } from './ask-morning.ts';
import { centreOf, createScale, findStretches } from './chart-geometry.ts';
import { toSparkPoints } from './spark-points.ts';

const WIDTH = 112;
const HEIGHT = 36;
const PLOT = { width: WIDTH, top: 4, height: HEIGHT - 8 };

/** The way of the food cost in a row of the list. Its numbers stand on the page of the venue, so nobody reads it aloud. */
export function Spark({ days, isAbove }: { readonly days: readonly ChartDay[]; readonly isAbove: boolean }) {
  const { points, last } = toSparkPoints(days);
  if (!last) return undefined;
  const scale = createScale([...points.flatMap(({ value }) => value ?? []), last.value], false, PLOT);
  const at = (index: number): string => `${centreOf(index, points.length, WIDTH)},${scale(points[index]?.value ?? 0)}`;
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
      <circle
        cx={centreOf(last.index, points.length, WIDTH)}
        cy={scale(last.value)}
        r={last.isIncomplete ? 3 : 3.5}
        fill={last.isIncomplete ? 'none' : 'currentColor'}
        stroke="currentColor"
        strokeWidth={last.isIncomplete ? 1.5 : 0}
      />
    </svg>
  );
}
