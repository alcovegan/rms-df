import { allDigits, type Fraction, fraction, isMore, kopecks, minus, sumOf } from './exact-morning.js';

/**
 * What the counts of one item in one warehouse say about what is missing, calculated without the code of the product and
 * with fractions of whole numbers.
 */
export interface FoundLine {
  /** ISO 8601 in UTC. */
  readonly at: string;
  /** Below zero something was missing. */
  readonly quantityDifference: string;
  readonly costDifference: string;
  readonly isReviewed: boolean;
}

export interface ExactShortage {
  /** Places of the first and of the last count of the run. */
  readonly first: number;
  readonly last: number;
  readonly quantity: string;
  /** All digits, never below 0. */
  readonly cost: string;
  /** How much was too much in the run right before. */
  readonly previousSurplus: string | null;
  /** And in the run right after. */
  readonly nextSurplus: string | null;
  /** Place of the last count of the run right after, if that had a surplus. */
  readonly nextLast: number | null;
}

/** A run is at most so long: what happens later than that after its first count begins another one. */
export const LONGEST_RUN_MS = 12 * 3_600_000;
const NOTHING = fraction('0');

/** Neighbouring counts, by their places. */
interface Run {
  readonly first: number;
  readonly last: number;
  /** Whether a reviewed count stands right before it. Nothing from before that has anything to do with it. */
  readonly isAfterReview: boolean;
}

function runsOf(lines: readonly FoundLine[]): Run[] {
  const runs: Run[] = [];
  for (const [place, line] of lines.entries()) {
    if (line.isReviewed) continue;
    const before = lines[place - 1];
    const isAfterReview = before?.isReviewed ?? false;
    const last = runs.at(-1);
    const begun = last && lines[last.first];
    if (last && begun && !isAfterReview && Date.parse(line.at) - Date.parse(begun.at) <= LONGEST_RUN_MS) runs[runs.length - 1] = { ...last, last: place };
    else runs.push({ first: place, last: place, isAfterReview });
  }
  return runs;
}

function sumIn(lines: readonly FoundLine[], { first, last }: Run, amount: (line: FoundLine) => string): Fraction {
  return sumOf(lines.slice(first, last + 1).map((line) => fraction(amount(line))));
}

/** The oldest first. The lines are in the order of happening. */
export function exactShortages(lines: readonly FoundLine[]): ExactShortage[] {
  const runs = runsOf(lines);
  return runs.flatMap((run, index): ExactShortage[] => {
    const quantity = minus(NOTHING, sumIn(lines, run, ({ quantityDifference }) => quantityDifference));
    if (!isMore(quantity, NOTHING)) return [];
    const cost = minus(NOTHING, sumIn(lines, run, ({ costDifference }) => costDifference));
    const surplusOf = (other: Run | undefined): string | null => {
      const surplus = other ? sumIn(lines, other, ({ quantityDifference }) => quantityDifference) : NOTHING;
      return isMore(surplus, NOTHING) ? allDigits(surplus) : null;
    };
    const after = runs[index + 1];
    const nextSurplus = surplusOf(after?.isAfterReview ? undefined : after);
    return [
      {
        first: run.first,
        last: run.last,
        quantity: allDigits(quantity),
        cost: isMore(cost, NOTHING) ? allDigits(cost) : '0',
        previousSurplus: surplusOf(run.isAfterReview ? undefined : runs[index - 1]),
        nextSurplus,
        nextLast: nextSurplus === null || !after ? null : after.last,
      },
    ];
  });
}

/** The answer of the calculation `item-shortages`. */
export function answerOfShortages(lines: readonly FoundLine[]): { readonly shortages: readonly Omit<ExactShortage, 'nextLast'>[] } {
  return { shortages: exactShortages(lines).map(({ nextLast: _nextLast, ...one }) => ({ ...one, cost: kopecks(fraction(one.cost)) })) };
}
