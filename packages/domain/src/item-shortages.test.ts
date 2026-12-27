import * as fc from 'fast-check';
import { expect, test } from 'vitest';

import { calculations, type Decimal, decimal, findShortages, type FoundCount, LONGEST_RUN_MS } from './index.ts';

const BEGINNING = Date.parse('2026-12-26T18:00:00Z');
const HOUR_MS = 3_600_000;

/** So many hours after the first one. */
function found(hour: number, quantityDifference: string, costDifference: string, isReviewed = false): FoundCount {
  return { at: new Date(BEGINNING + hour * HOUR_MS), quantityDifference: decimal(quantityDifference), costDifference: decimal(costDifference), isReviewed };
}

const textOf = (number: Decimal | undefined): string | undefined => number?.toString();

function shown(...counts: readonly FoundCount[]) {
  return findShortages(counts).map(({ first, last, quantity, cost, previousSurplus }) => [first, last, textOf(quantity), textOf(cost), textOf(previousSurplus)]);
}

test('12.2 kg instead of 13: 0.8 kg are missing with their exact money', () => {
  expect(shown(found(0, '-0.8', '-282.4827586207'))).toEqual([[0, 0, '0.8', '282.4827586207', undefined]]);
});

test('nothing counted, everything there and too much are no shortage', () => {
  expect([shown(), shown(found(0, '0', '0')), shown(found(0, '0.5', '176.55'))]).toEqual([[], [], []]);
});

test('32 typed instead of 3.2 and the count after it are one shortage of what is really missing', () => {
  expect(shown(found(0, '28', '9886.8965517241'), found(0.1, '-28.8', '-10169.3793103448'))).toEqual([[0, 1, '0.8', '282.4827586207', undefined]]);
});

test('a run is twelve hours long from its first count, however close the others are to each other', () => {
  const [first, second] = [found(0, '-1', '-10'), found(11, '-2', '-20')];
  expect(shown(first, second, found(12, '-3', '-30'))).toEqual([[0, 2, '6', '60', undefined]]);
  const later = { ...found(0, '-3', '-30'), at: new Date(BEGINNING + LONGEST_RUN_MS + 1) };
  expect(shown(first, second, later)).toEqual([
    [0, 1, '3', '30', undefined],
    [2, 2, '3', '30', undefined],
  ]);
});

test('a surplus of the run right before is told, one of an earlier run is not', () => {
  expect(shown(found(0, '5', '500'), found(1, '-1.5', '-150'), found(30, '-2', '-200'), found(60, '-1', '-100'))).toEqual([
    [2, 2, '2', '200', '3.5'],
    [3, 3, '1', '100', undefined],
  ]);
});

test('a surplus of the run right after is told with the place of its last count, unless a reviewed count stands between', () => {
  const next = (...counts: readonly FoundCount[]) => findShortages(counts).map(({ nextSurplus }) => nextSurplus && [textOf(nextSurplus.quantity), nextSurplus.last]);
  const tooLittle = found(0, '-3.68', '-1299.41');
  expect(next(tooLittle, found(48, '2.5', '880'), found(49, '0.38', '137'))).toEqual([['2.88', 2]]);
  expect(next(tooLittle, found(48, '0', '0'), found(96, '2.88', '1017'))).toEqual([undefined]);
  expect(next(tooLittle, found(48, '1', '1', true), found(49, '2.88', '1017'))).toEqual([undefined]);
  expect(next(tooLittle)).toEqual([undefined]);
});

test('a reviewed count ends a run, is in none, and nothing from before it is told', () => {
  expect(shown(found(0, '-1', '-10'), found(1, '-2', '-20', true), found(2, '-3', '-30'))).toEqual([
    [0, 0, '1', '10', undefined],
    [2, 2, '3', '30', undefined],
  ]);
  expect(shown(found(0, '28', '9886.90'), found(20, '-1', '-10', true), found(40, '-2', '-20'))).toEqual([[2, 2, '2', '20', undefined]]);
});

test('the money is never below zero, although the quantity is missing', () => {
  expect(shown(found(0, '1', '150'), found(1, '-1.5', '-120'))).toEqual([[0, 1, '0.5', '0', undefined]]);
});

/** Whole numbers, so that the sums can be checked without `Decimal`. */
const history = fc.array(
  fc.record({ pause: fc.constantFrom(0, 1, HOUR_MS, 5 * HOUR_MS, LONGEST_RUN_MS - 1, LONGEST_RUN_MS, LONGEST_RUN_MS + 1), quantity: fc.integer({ min: -20, max: 20 }), isReviewed: fc.boolean() }),
  { maxLength: 12 },
);

test('whatever was counted: every count is in one shortage at most, and a shortage is what its counts add up to', async () => {
  await fc.assert(
    fc.property(history, (steps) => {
      let at = BEGINNING;
      const counts = steps.map(({ pause, quantity, isReviewed }): FoundCount => {
        at += pause;
        return { at: new Date(at), quantityDifference: decimal(String(quantity)), costDifference: decimal(String(quantity * 7)), isReviewed };
      });
      let end = -1;
      for (const { first, last, quantity, cost } of findShortages(counts)) {
        expect(first).toBeGreaterThan(end);
        end = last;
        const own = counts.slice(first, last + 1);
        expect(own.some(({ isReviewed }) => isReviewed)).toBe(false);
        expect((own.at(-1)?.at.getTime() ?? 0) - (own[0]?.at.getTime() ?? 0)).toBeLessThanOrEqual(LONGEST_RUN_MS);
        const missing = -steps.slice(first, last + 1).reduce((sum, step) => sum + step.quantity, 0);
        expect(missing).toBeGreaterThan(0);
        expect([quantity.toString(), cost.toString()]).toEqual([String(missing), String(missing * 7)]);
      }
    }),
  );
});

test('a pause longer than a run and a reviewed count part a history into pieces that can be looked at one by one', async () => {
  await fc.assert(
    fc.property(history, history, (before, after) => {
      const toCounts = (steps: typeof before, start: number): FoundCount[] => {
        let at = start;
        return steps.map(({ pause, quantity, isReviewed }) => {
          at += pause;
          return { at: new Date(at), quantityDifference: decimal(String(quantity)), costDifference: decimal('0'), isReviewed };
        });
      };
      const [one, other] = [toCounts(before, BEGINNING), toCounts(after, BEGINNING + 12 * 13 * HOUR_MS + LONGEST_RUN_MS)];
      const placesOf = (counts: readonly FoundCount[], from: number) => findShortages(counts).map(({ first, last, quantity }) => [first + from, last + from, quantity.toString()]);
      expect(placesOf([...one, ...other], 0)).toEqual([...placesOf(one, 0), ...placesOf(other, one.length)]);
    }),
  );
});

test('item-shortages by its name: money in kopecks, quantities exact, and what is not there is null', () => {
  const count = (at: string, quantityDifference: string, costDifference: string) => ({ at, quantityDifference, costDifference, isReviewed: false });
  const calculate = calculations['item-shortages'];
  expect(calculate?.({ counts: [count('2026-12-26T18:00:00Z', '28.00', '9886.8965517241'), count('2026-12-27T06:00:00.001Z', '-0.3333333333', '-0.005')] })).toEqual({
    shortages: [{ first: 1, last: 1, quantity: '0.3333333333', cost: '0.01', previousSurplus: '28', nextSurplus: null }],
  });
  expect(calculate?.({ counts: [count('2026-12-26T18:00:00Z', '-3.68', '-1299.41'), count('2026-12-28T18:00:00Z', '2.880', '1016.94')] })).toEqual({
    shortages: [{ first: 0, last: 0, quantity: '3.68', cost: '1299.41', previousSurplus: null, nextSurplus: '2.88' }],
  });
  expect(() => calculate?.({ counts: [count('yesterday', '1', '1')] })).toThrow(/"at"/);
  expect(() => calculate?.({ counts: [{ ...count('2026-12-26T18:00:00Z', '1', '1'), isReviewed: 'no' }] })).toThrow(/"isReviewed"/);
});
