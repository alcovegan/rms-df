import type { ChartPoint } from './chart-days.ts';

/** Room above the highest value and below the lowest one, as a part of the height between them. Only for a line: columns stand on their zero. */
const LINE_ROOM = 0.18;

export interface Plot {
  readonly width: number;
  /** Where the values are drawn, from the upper edge. */
  readonly top: number;
  readonly height: number;
}

/** Every day has the same part of the width, whatever is drawn in it. So a finger finds the same day in every chart. */
export function centreOf(index: number, count: number, width: number): number {
  return (width / count) * (index + 0.5);
}

/** The day under a pointer. Beside the chart it is the nearest one. */
export function dayAt(x: number, count: number, width: number): number {
  return Math.min(count - 1, Math.max(0, Math.floor((x / width) * count)));
}

/** Tells how high a value stands. Without any difference between the values all of them stand in the middle. */
export function createScale(values: readonly number[], hasZero: boolean, { top, height }: Plot): (value: number) => number {
  const all = hasZero ? [...values, 0] : values;
  const [lowest, highest] = [Math.min(...all), Math.max(...all)];
  const span = highest - lowest;
  if (span === 0) return () => top + (hasZero ? height : height / 2);
  const room = hasZero ? 0 : span * LINE_ROOM;
  return (value) => top + ((highest + room - value) / (span + 2 * room)) * height;
}

/** A day that was almost as planned is a day too. */
const LEAST_COLUMN = 2;

/** Where a column ends: on the side of its value, and never so near to its foot that nobody sees it. */
export function endOf(value: number, foot: number, scale: (value: number) => number): number {
  const end = scale(value);
  if (Math.abs(end - foot) >= LEAST_COLUMN) return end;
  return value < 0 ? foot + LEAST_COLUMN : foot - LEAST_COLUMN;
}

const CORNER = 6;

/** A column with a round end and a flat foot, upwards or downwards. */
export function columnPath(centre: number, width: number, foot: number, end: number): string {
  const [left, right] = [centre - width / 2, centre + width / 2];
  const corner = Math.min(CORNER, width / 2, Math.abs(foot - end));
  const inner = end < foot ? end + corner : end - corner;
  return `M${left},${foot}V${inner}Q${left},${end} ${left + corner},${end}H${right - corner}Q${right},${end} ${right},${inner}V${foot}Z`;
}

const NAME_GAP = 6;
/** From the line to the baseline of a name of 12 points: in the middle of its letters, or below them. */
const [NAME_BESIDE, NAME_BELOW] = [4, 16];

export interface NamePlace {
  readonly x: number;
  readonly y: number;
  readonly anchor: 'start' | 'end';
}

/**
 * Where the name of a level line stands. A line that begins late, because there was nothing before, has room for it on its left,
 * so the name is never cut at the right edge. One that begins at the left edge has the name below its beginning.
 */
export function placeName(lineStart: number, lineHeight: number, nameWidth: number): NamePlace {
  if (lineStart >= nameWidth + NAME_GAP) return { x: lineStart - NAME_GAP, y: lineHeight + NAME_BESIDE, anchor: 'end' };
  return { x: lineStart, y: lineHeight + NAME_BELOW, anchor: 'start' };
}

/** Days one after the other that a line may join. */
export interface Stretch {
  /** Places of the days among all of them. */
  readonly days: readonly number[];
}

/** Where a day has no value the line is broken: nobody knows what stands between. */
export function findStretches(points: readonly Pick<ChartPoint, 'value'>[]): Stretch[] {
  const stretches: number[][] = [];
  let isBroken = true;
  for (const [index, { value }] of points.entries()) {
    if (value === undefined) {
      isBroken = true;
      continue;
    }
    if (isBroken) stretches.push([]);
    stretches.at(-1)?.push(index);
    isBroken = false;
  }
  return stretches.map((days) => ({ days }));
}
