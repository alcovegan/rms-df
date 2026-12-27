import { calculate } from '../../support/calculations.js';
import { answerOfShortages, type FoundLine, LONGEST_RUN_MS } from '../../support/exact-shortages.js';
import { createRandom } from '../../support/exact-stock.js';
import { expect, test } from '../../support/stock-system.js';

/** The calculation `item-shortages` by its name: what the counts of one item say about what is really missing. */
test.describe.configure({ mode: 'default', timeout: 60_000 });

const NAME = 'item-shortages';
const BEGINNING = Date.parse('2026-12-26T18:00:00Z');
const HOUR_MS = 3_600_000;

interface Shortage {
  readonly first: number;
  readonly last: number;
  readonly quantity: string;
  readonly cost: string;
  readonly previousSurplus: string | null;
  readonly nextSurplus: string | null;
}

/** So many hours after the first one. */
function found(hour: number, quantityDifference: string, costDifference: string, isReviewed = false): FoundLine {
  return { at: new Date(BEGINNING + hour * HOUR_MS).toISOString().replace('.000Z', 'Z'), quantityDifference, costDifference, isReviewed };
}
const missing = (first: number, last: number, quantity: string, cost: string, previousSurplus: string | null = null, nextSurplus: string | null = null): Shortage => ({ first, last, quantity, cost, previousSurplus, nextSurplus });

/** 32 kg were typed instead of 3.2. By the books there were 4, and a kilogram costs 353.10… */
const MISTYPED = ['28', '9886.8965517241'] as const;
const COUNTED_AGAIN = ['-28.8', '-10169.3793103448'] as const;

/** Counted by hand from the words of the contract. */
const CASES: readonly { readonly what: string; readonly counts: readonly FoundLine[]; readonly shortages: readonly Shortage[] }[] = [
  { what: 'nobody has counted', counts: [], shortages: [] },
  { what: 'S59: 12.2 kg instead of 13', counts: [found(0, '-0.8', '-282.4827586207')], shortages: [missing(0, 0, '0.8', '282.48')] },
  { what: 'everything is there', counts: [found(0, '0', '0')], shortages: [] },
  { what: 'too much is no shortage below zero', counts: [found(0, '0.5', '176.55')], shortages: [] },
  {
    what: '32 typed instead of 3.2 and the count after it are one shortage of 0.8 kg, and not one of 10 169.38 ₽',
    counts: [found(0, ...MISTYPED), found(0.1, ...COUNTED_AGAIN)],
    shortages: [missing(0, 1, '0.8', '282.48')],
  },
  {
    what: 'exactly twelve hours later it still belongs together',
    counts: [found(0, ...MISTYPED), found(12, ...COUNTED_AGAIN)],
    shortages: [missing(0, 1, '0.8', '282.48')],
  },
  {
    what: 'a millisecond more than twelve hours: nothing is set off, and the surplus before is told',
    counts: [found(0, ...MISTYPED), { ...found(12, ...COUNTED_AGAIN), at: '2026-12-27T06:00:00.001Z' }],
    shortages: [missing(1, 1, '28.8', '10169.38', '28')],
  },
  {
    what: 'three within twelve hours are one, the last one exactly twelve hours after the first',
    counts: [found(0, '-1', '-10'), found(6, '-2', '-20'), found(12, '-3', '-30')],
    shortages: [missing(0, 2, '6', '60.00')],
  },
  {
    what: 'twelve hours are counted from the first count and not from the one before: a millisecond more begins another run, the oldest first',
    counts: [found(0, '-1', '-10'), found(11, '-2', '-20'), { ...found(12, '-3', '-30'), at: '2026-12-27T06:00:00.001Z' }],
    shortages: [missing(0, 1, '3', '30.00'), missing(2, 2, '3', '30.00')],
  },
  {
    what: 'the next run has twelve hours of its own, from its own first count',
    counts: [found(0, '-1', '-10'), found(8, '-1', '-10'), found(16, '-2', '-20'), found(24, '-2', '-20'), found(28, '-2', '-20'), found(29, '-4', '-40')],
    shortages: [missing(0, 1, '2', '20.00'), missing(2, 4, '6', '60.00'), missing(5, 5, '4', '40.00')],
  },
  {
    what: 'counted at 10 and at 22 every day: a surplus of three days ago hides nothing of today',
    counts: [found(0, '5', '500'), found(12, '0', '0'), found(24, '0', '0'), found(36, '0', '0'), found(48, '0', '0'), found(60, '0', '0'), found(72, '0', '0'), found(84, '-1', '-100')],
    shortages: [missing(6, 7, '1', '100.00')],
  },
  { what: 'missing in the morning and in the evening is added up', counts: [found(0, '-0.3', '-90'), found(10, '-0.2', '-60.5')], shortages: [missing(0, 1, '0.5', '150.50')] },
  { what: 'found again: the run ends in nothing', counts: [found(0, '-2', '-200'), found(1, '2', '200')], shortages: [] },
  { what: 'more was found than was missing', counts: [found(0, '-2', '-200'), found(1, '2.5', '250')], shortages: [] },
  {
    what: 'a run that ends in nothing stands between a surplus and a shortage like any other',
    counts: [found(0, '5', '500'), found(20, '-1', '-100'), found(21, '1', '100'), found(40, '-2', '-200')],
    shortages: [missing(3, 3, '2', '200.00')],
  },
  {
    what: 'the surplus before is that of its whole run',
    counts: [found(0, '5', '500'), found(1, '-1.5', '-150'), found(30, '-2', '-200')],
    shortages: [missing(2, 2, '2', '200.00', '3.5')],
  },
  {
    what: 'only the run right before counts, not an earlier one',
    counts: [found(0, '5', '500'), found(20, '-1', '-100'), found(40, '-2', '-200')],
    shortages: [missing(1, 1, '1', '100.00', '5'), missing(2, 2, '2', '200.00')],
  },
  {
    what: '0.32 typed instead of 3.2, and counted again two days later: the surplus after it is told',
    counts: [found(0, '-3.68', '-1299.4206896552'), found(48, '2.88', '1016.9379310345')],
    shortages: [missing(0, 0, '3.68', '1299.42', null, '2.88')],
  },
  {
    what: 'a surplus on both sides, each of a whole run',
    counts: [found(0, '2', '20'), found(1, '-0.5', '-5'), found(20, '-3', '-30'), found(40, '3', '30'), found(41, '-2', '-20')],
    shortages: [missing(2, 2, '3', '30.00', '1.5', '1')],
  },
  {
    what: 'one surplus between two shortages is told by both',
    counts: [found(0, '-1', '-10'), found(20, '1', '10'), found(40, '-1', '-10')],
    shortages: [missing(0, 0, '1', '10.00', null, '1'), missing(2, 2, '1', '10.00', '1')],
  },
  {
    what: 'a run after it that ends in nothing or in a shortage is no surplus, and the one after that is too far',
    counts: [found(0, '-1', '-10'), found(20, '1', '10'), found(21, '-1', '-10'), found(40, '-2', '-20'), found(60, '-3', '-30'), found(80, '0', '0'), found(100, '9', '90')],
    shortages: [missing(0, 0, '1', '10.00'), missing(3, 3, '2', '20.00'), missing(4, 4, '3', '30.00')],
  },
  {
    what: 'a reviewed count between a shortage and a surplus: the surplus is not told',
    counts: [found(0, '-2', '-20'), found(20, '-1', '-10', true), found(40, '2', '20')],
    shortages: [missing(0, 0, '2', '20.00')],
  },
  { what: 'a reviewed count is in none', counts: [found(0, '-0.8', '-282.4827586207', true)], shortages: [] },
  {
    what: 'a reviewed count ends the run: the next one begins anew, however close it is',
    counts: [found(0, '-0.8', '-282.4827586207', true), found(1, '-0.3', '-105.93')],
    shortages: [missing(1, 1, '0.3', '105.93')],
  },
  {
    what: 'a reviewed count between two others keeps them apart',
    counts: [found(0, '-1', '-10'), found(1, '-2', '-20', true), found(2, '-3', '-30')],
    shortages: [missing(0, 0, '1', '10.00'), missing(2, 2, '3', '30.00')],
  },
  {
    what: 'a reviewed count between a surplus and a shortage: the surplus is not told',
    counts: [found(0, '28', '9886.90'), found(20, '-1', '-10', true), found(40, '-2', '-20')],
    shortages: [missing(2, 2, '2', '20.00')],
  },
  {
    what: 'a surplus that somebody has reviewed together with its run is not told either',
    counts: [found(0, ...MISTYPED, true), found(0.1, ...COUNTED_AGAIN, true), found(30, '-0.5', '-176.55')],
    shortages: [missing(2, 2, '0.5', '176.55')],
  },
  {
    what: 'something is missing, although the money is on the other side: there is no money below 0',
    counts: [found(0, '1', '150'), found(1, '-1.5', '-120')],
    shortages: [missing(0, 1, '0.5', '0.00')],
  },
  { what: 'goods that cost nothing can be missing too', counts: [found(0, '-3', '0')], shortages: [missing(0, 0, '3', '0.00')] },
  { what: 'exactly half a kopeck goes away from zero', counts: [found(0, '-1', '-0.005'), found(20, '-1', '-0.0049999999')], shortages: [missing(0, 0, '1', '0.01'), missing(1, 1, '1', '0.00')] },
  { what: 'the last digit of a quantity is not lost, and money is added up before it is rounded', counts: [found(0, '-0.3333333333', '-0.004'), found(1, '-0.0000000001', '-0.004')], shortages: [missing(0, 1, '0.3333333334', '0.01')] },
  { what: 'the largest numbers stay exact', counts: [found(0, '-999999.999', '-9999999999989.9999000001'), found(1, '-0.0000000001', '-0.0000000009')], shortages: [missing(0, 1, '999999.9990000001', '9999999999990.00')] },
  { what: 'two counts at one moment belong together', counts: [found(0, '2', '20'), found(0, '-3', '-30')], shortages: [missing(0, 1, '1', '10.00')] },
];

for (const { what, counts, shortages } of CASES) {
  test(what, async ({ checkout, stock }) => {
    expect(stock.system.hasExited).toBe(false); // it has installed the packages of the checkout
    expect(answerOfShortages(counts), 'the fractions of the scenarios say the same').toEqual({ shortages });
    expect(await calculate(checkout.directory, NAME, [{ counts }])).toEqual([{ shortages }]);
  });
}

test('two thousand random histories agree with fractions', async ({ checkout, stock }) => {
  expect(stock.system.hasExited).toBe(false);
  const random = createRandom(11);
  /** Often right at the border of twelve hours. */
  const pauses = [0, 1, 60_000, HOUR_MS, LONGEST_RUN_MS - 1, LONGEST_RUN_MS, LONGEST_RUN_MS + 1, 5 * HOUR_MS, 30 * HOUR_MS];
  const difference = (units: number, places: number): string => {
    const whole = `${Math.trunc(units / 10 ** places)}.${String(units % 10 ** places).padStart(places, '0')}`.replace(/\.?0+$/, '');
    return whole === '' ? '0' : whole;
  };
  const inputs = Array.from({ length: 2_000 }, () => {
    let at = BEGINNING;
    const counts = Array.from({ length: random(9) }, (): FoundLine => {
      at += pauses[random(pauses.length)] ?? 0;
      const [sign, quantity] = [['', '-', '-'][random(3)] ?? '', random(5) === 0 ? 0 : random(40)];
      const [amount, money] = [difference(quantity, 1), difference(quantity * (1 + random(90_000)), 3)];
      return { at: new Date(at).toISOString(), quantityDifference: amount === '0' ? '0' : `${sign}${amount}`, costDifference: money === '0' ? '0' : `${sign}${money}`, isReviewed: random(5) === 0 };
    });
    return { counts };
  });
  const expected = inputs.map(({ counts }) => answerOfShortages(counts));
  const all = expected.flatMap(({ shortages }) => shortages);
  expect(all.length, 'there is something to compare').toBeGreaterThan(1_000);
  expect(all.filter(({ previousSurplus }) => previousSurplus !== null).length).toBeGreaterThan(100);
  expect(all.filter(({ nextSurplus }) => nextSurplus !== null).length).toBeGreaterThan(100);
  expect(all.filter(({ first, last }) => last > first + 1).length).toBeGreaterThan(100);
  const answers = await calculate(checkout.directory, NAME, inputs);
  if (!Array.isArray(answers)) throw new Error('One answer for every input');
  for (const [index, answer] of answers.entries()) expect(answer, JSON.stringify(inputs[index])).toEqual(expected[index]);
});
