import { type Decimal, decimal } from './decimal.ts';
import { sumOf } from './sums.ts';

/** What is counted later than that after the first count of a run begins another one. */
export const LONGEST_RUN_MS = 12 * 3_600_000;
/** So many shortages go into one review: a person looks at them, and the server records all of them or none. */
export const MOST_REVIEWED_AT_ONCE = 200;
const NOTHING = decimal('0');

/** What a count has found of one item in one warehouse. */
export interface FoundCount {
  readonly at: Date;
  /** Below zero something was missing. */
  readonly quantityDifference: Decimal;
  readonly costDifference: Decimal;
  /** Somebody has looked at it and has said that nothing more is to be done. */
  readonly isReviewed: boolean;
}

export interface ItemShortage {
  /** Places of the first and of the last count of the run among all counts. */
  readonly first: number;
  readonly last: number;
  readonly quantity: Decimal;
  /** Exact, never below zero. */
  readonly cost: Decimal;
  /** How much was too much in the run right before. Undefined if nothing was, or if somebody has reviewed a count between them. */
  readonly previousSurplus: Decimal | undefined;
  /** The same of the run right after: maybe the goods were found again. `last`: the place of its last count. */
  readonly nextSurplus: { readonly quantity: Decimal; readonly last: number } | undefined;
}

interface Run {
  readonly first: number;
  readonly counts: FoundCount[];
  /** The count right before it is a reviewed one. */
  readonly isAfterReview: boolean;
}

/** Counts close together are one: 32 typed instead of 3.2 and the count after it say together what is really there. */
function toRuns(counts: readonly FoundCount[]): Run[] {
  const runs: Run[] = [];
  let isAfterReview = false;
  for (const [place, count] of counts.entries()) {
    if (count.isReviewed) {
      isAfterReview = true;
      continue;
    }
    const run = runs.at(-1);
    const begun = run?.counts[0];
    if (run && begun && !isAfterReview && count.at.getTime() - begun.at.getTime() <= LONGEST_RUN_MS) run.counts.push(count);
    else runs.push({ first: place, counts: [count], isAfterReview });
    isAfterReview = false;
  }
  return runs;
}

function atLeastNothing(amount: Decimal): Decimal {
  return amount.isMoreThan(NOTHING) ? amount : NOTHING;
}

/** What is missing of one item in one warehouse, the oldest first. The counts are in the order of happening. */
export function findShortages(counts: readonly FoundCount[]): ItemShortage[] {
  const runs = toRuns(counts).map((run) => ({ ...run, difference: sumOf(run.counts.map(({ quantityDifference }) => quantityDifference)) }));
  return runs.flatMap(({ first, counts: own, isAfterReview, difference }, index): ItemShortage[] => {
    const quantity = NOTHING.minus(difference);
    if (!quantity.isMoreThan(NOTHING)) return [];
    const before = isAfterReview ? undefined : runs[index - 1]?.difference;
    const next = runs[index + 1];
    const isFoundAgain = next !== undefined && !next.isAfterReview && next.difference.isMoreThan(NOTHING);
    return [
      {
        first,
        last: first + own.length - 1,
        quantity,
        cost: atLeastNothing(NOTHING.minus(sumOf(own.map(({ costDifference }) => costDifference)))),
        previousSurplus: before?.isMoreThan(NOTHING) ? before : undefined,
        nextSurplus: isFoundAgain ? { quantity: next.difference, last: next.first + next.counts.length - 1 } : undefined,
      },
    ];
  });
}
