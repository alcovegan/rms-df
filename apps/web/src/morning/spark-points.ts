import type { ChartDay } from './ask-morning.ts';
import { findMissingPart } from './numbers.ts';

export interface SparkPoints {
  /** What the line goes through. Without a value it has a gap there. */
  readonly points: readonly { readonly value: number | undefined }[];
  /** The last day with a food cost gets a dot. */
  readonly last: { readonly index: number; readonly value: number; readonly isIncomplete: boolean } | undefined;
}

export function toSparkPoints(days: readonly ChartDay[]): SparkPoints {
  const known = days.flatMap(({ foodCost, revenueWithoutCost }, index) =>
    foodCost === null ? [] : [{ index, value: Number(foodCost), isIncomplete: findMissingPart(revenueWithoutCost) !== undefined }],
  );
  const complete = new Map(known.filter(({ isIncomplete }) => !isIncomplete).map(({ index, value }) => [index, value]));
  return { points: days.map((_, index) => ({ value: complete.get(index) })), last: known.at(-1) };
}
