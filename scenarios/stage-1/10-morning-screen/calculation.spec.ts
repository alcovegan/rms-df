import { calculate } from '../../support/calculations.js';
import { type ExactDay, exactDay, fraction, kopecks, percent } from '../../support/exact-morning.js';
import { createRandom } from '../../support/exact-stock.js';
import { expect, test } from '../../support/stock-system.js';

/** The calculation `venue-day` by its name: what a venue has overspent on a day, and which items have become dearer. */
test.describe.configure({ mode: 'default', timeout: 60_000 });

const NAME = 'venue-day';

interface Sale {
  readonly revenue: string;
  readonly cost: string | null;
}
interface Item {
  readonly item: string;
  readonly quantity: string;
  readonly cost: string;
  readonly earlierPrice: string | null;
}
interface Input {
  readonly target: string | null;
  readonly sales: readonly Sale[];
  readonly items: readonly Item[];
}
interface Answer {
  readonly revenue: string;
  readonly cost: string | null;
  readonly revenueWithoutCost: string;
  readonly foodCost: string | null;
  readonly deviation: string | null;
  readonly overspend: string | null;
  readonly causes: readonly { readonly item: string; readonly contribution: string }[];
}

const sold = (revenue: string, cost: string | null): Sale => ({ revenue, cost });
const took = (item: string, quantity: string, cost: string, earlierPrice: string | null): Item => ({ item, quantity, cost, earlierPrice });
/** 100 roubles more than planned: 230 of 1000 at 13 %. */
const HUNDRED_TOO_MUCH = { target: '13', sales: [sold('1000', '230')] } as const;
const HUNDRED = { revenue: '1000.00', cost: '230.00', revenueWithoutCost: '0.00', foodCost: '23', deviation: '10', overspend: '100.00' } as const;

/** Counted by hand from the words of the contract. */
const CASES: readonly { readonly what: string; readonly input: Input; readonly answer: Answer }[] = [
  {
    what: 'S5',
    input: { target: '13', sales: [sold('4500', '619.6551724138')], items: [took('chicken', '1.5', '529.6551724138', '340'), took('sauce', '0.3', '90', '300')] },
    answer: { revenue: '4500.00', cost: '619.66', revenueWithoutCost: '0.00', foodCost: '13.8', deviation: '0.8', overspend: '34.66', causes: [{ item: 'chicken', contribution: '19.66' }] },
  },
  {
    what: 'a dish without a cost: the food cost is that of the whole revenue, the overspend only that of the known part',
    input: { target: '13', sales: [sold('4500', '619.6551724138'), sold('520', null)], items: [took('chicken', '1.5', '529.6551724138', '340')] },
    // 619.655… of 5020 are 12.34 %. With the whole revenue it would look like a saving of 32.94.
    answer: { revenue: '5020.00', cost: '619.66', revenueWithoutCost: '520.00', foodCost: '12.3', deviation: null, overspend: '34.66', causes: [{ item: 'chicken', contribution: '19.66' }] },
  },
  {
    what: 'no cost at all is no zero',
    input: { target: '13', sales: [sold('520', null), sold('180', null)], items: [] },
    answer: { revenue: '700.00', cost: null, revenueWithoutCost: '700.00', foodCost: null, deviation: null, overspend: null, causes: [] },
  },
  {
    what: 'nothing was sold',
    input: { target: '13', sales: [], items: [] },
    answer: { revenue: '0.00', cost: null, revenueWithoutCost: '0.00', foodCost: null, deviation: null, overspend: null, causes: [] },
  },
  {
    what: 'nobody has set a target: the food cost is known, and nothing can be said about it',
    input: { target: null, sales: [sold('4500', '619.6551724138')], items: [took('chicken', '1.5', '529.6551724138', '340')] },
    answer: { revenue: '4500.00', cost: '619.66', revenueWithoutCost: '0.00', foodCost: '13.8', deviation: null, overspend: null, causes: [] },
  },
  {
    what: 'less than planned: nothing has to be explained, although the chicken is dearer',
    input: { target: '14', sales: [sold('4500', '619.6551724138')], items: [took('chicken', '1.5', '529.6551724138', '340')] },
    answer: { revenue: '4500.00', cost: '619.66', revenueWithoutCost: '0.00', foodCost: '13.8', deviation: '-0.2', overspend: '-10.34', causes: [] },
  },
  {
    what: 'exactly as planned: 0 without a sign, and nothing to explain',
    input: { target: '14', sales: [sold('1000', '140')], items: [took('chicken', '1', '140', '10')] },
    answer: { revenue: '1000.00', cost: '140.00', revenueWithoutCost: '0.00', foodCost: '14', deviation: '0', overspend: '0.00', causes: [] },
  },
  {
    what: 'a little less than nothing is written without a minus',
    input: { target: '14', sales: [sold('1000', '139.996')], items: [] },
    answer: { revenue: '1000.00', cost: '140.00', revenueWithoutCost: '0.00', foodCost: '14', deviation: '0', overspend: '0.00', causes: [] },
  },
  {
    what: 'exactly half goes away from zero: 13.85 % and 0.005 roubles',
    input: { target: '13', sales: [sold('1000', '138.5'), sold('0', '0.005')], items: [] },
    answer: { revenue: '1000.00', cost: '138.51', revenueWithoutCost: '0.00', foodCost: '13.9', deviation: '0.9', overspend: '8.51', causes: [] },
  },
  {
    what: 'below zero half goes away from it too',
    input: { target: '20', sales: [sold('1000', '199.995')], items: [] },
    answer: { revenue: '1000.00', cost: '200.00', revenueWithoutCost: '0.00', foodCost: '20', deviation: '0', overspend: '-0.01', causes: [] },
  },
  {
    what: 'the deviation adds up with what a person sees: 13.75 % are shown as 13.8, and that is 0.2 below 14',
    input: { target: '14', sales: [sold('1000', '137.5')], items: [] },
    answer: { revenue: '1000.00', cost: '137.50', revenueWithoutCost: '0.00', foodCost: '13.8', deviation: '-0.2', overspend: '-2.50', causes: [] },
  },
  {
    what: 'a target with a half',
    input: { target: '13.5', sales: [sold('333.33', '45')], items: [] },
    // 13.5 % of 333.33 are 44.99955, and 45 are 13.500135 % of it.
    answer: { revenue: '333.33', cost: '45.00', revenueWithoutCost: '0.00', foodCost: '13.5', deviation: '0', overspend: '0.00', causes: [] },
  },
  {
    what: 'given away: a cost without a revenue is overspent as a whole, and there is no percentage of nothing',
    input: { target: '13', sales: [sold('0', '50')], items: [took('oil', '1', '50', '20')] },
    answer: { revenue: '0.00', cost: '50.00', revenueWithoutCost: '0.00', foodCost: null, deviation: null, overspend: '50.00', causes: [{ item: 'oil', contribution: '30.00' }] },
  },
  {
    what: 'a return takes its revenue away again',
    input: { target: '13', sales: [sold('1000', '130'), sold('-200', '0')], items: [] },
    answer: { revenue: '800.00', cost: '130.00', revenueWithoutCost: '0.00', foodCost: '16.3', deviation: '3.3', overspend: '26.00', causes: [] },
  },
  {
    what: 'more than everything',
    input: { target: '30', sales: [sold('100', '1234.5')], items: [] },
    answer: { revenue: '100.00', cost: '1234.50', revenueWithoutCost: '0.00', foodCost: '1234.5', deviation: '1204.5', overspend: '1204.50', causes: [] },
  },
  {
    what: 'a cause from exactly a fifth on, and not a kopeck below',
    input: { ...HUNDRED_TOO_MUCH, items: [took('exactly', '1', '30', '10'), took('less', '1', '29.99', '10')] },
    answer: { ...HUNDRED, causes: [{ item: 'exactly', contribution: '20.00' }] },
  },
  {
    what: 'the comparison is made before anything is rounded: 19.996 are shown as 20.00 and are less than a fifth',
    input: { ...HUNDRED_TOO_MUCH, items: [took('almost', '1', '29.996', '10')] },
    answer: { ...HUNDRED, causes: [] },
  },
  {
    what: 'the largest first, and of two equal ones by the name',
    input: { ...HUNDRED_TOO_MUCH, items: [took('c', '1', '35', '10'), took('b', '2', '80', '20'), took('a', '1', '65', '40'), took('d', '1', '70', '10')] },
    answer: { ...HUNDRED, causes: [{ item: 'd', contribution: '60.00' }, { item: 'b', contribution: '40.00' }, { item: 'a', contribution: '25.00' }, { item: 'c', contribution: '25.00' }] },
  },
  {
    what: 'an item without a price of then is no cause, whatever it costs, and neither is a cheaper one',
    input: { ...HUNDRED_TOO_MUCH, items: [took('new', '1', '200', null), took('cheaper', '1', '20', '50'), took('same', '1', '10', '10')] },
    answer: { ...HUNDRED, causes: [] },
  },
  {
    what: 'what came for nothing then has not become dearer, however the 0 is written',
    input: { ...HUNDRED_TOO_MUCH, items: [took('gift', '1', '90', '0'), took('present', '1', '95', '0.00'), took('bought', '1', '31', '1')] },
    answer: { ...HUNDRED, causes: [{ item: 'bought', contribution: '30.00' }] },
  },
  {
    what: 'a contribution may be more than the whole overspend: something else has become cheaper',
    input: { ...HUNDRED_TOO_MUCH, items: [took('dear', '2', '200', '20'), took('cheap', '1', '30', '90')] },
    answer: { ...HUNDRED, causes: [{ item: 'dear', contribution: '160.00' }] },
  },
];

test('gives the numbers counted by hand', async ({ checkout, stock }) => {
  expect(stock.system.hasExited).toBe(false); // it has installed the packages of the checkout
  const results = await calculate(checkout.directory, NAME, CASES.map(({ input }) => input));
  if (!Array.isArray(results)) throw new Error('Expected one answer for every case');
  for (const [index, { what, answer }] of CASES.entries()) expect.soft(results[index], what).toEqual(answer);
});

function toAnswer({ revenue, cost, revenueWithoutCost, foodCost, deviation, overspend, causes }: ExactDay): Answer {
  return {
    revenue: kopecks(revenue),
    cost: cost && kopecks(cost),
    revenueWithoutCost: kopecks(revenueWithoutCost),
    foodCost,
    deviation,
    overspend: overspend && kopecks(overspend),
    causes: causes.map(({ item, contribution }) => ({ item, contribution: kopecks(contribution) })),
  };
}

function toExact({ target, sales, items }: Input): ExactDay {
  return exactDay({
    target,
    sales,
    items: items.map(({ earlierPrice, ...item }) => {
      if (earlierPrice === null) return { ...item, earlierPrice };
      const { top, bottom } = fraction(earlierPrice);
      return { ...item, earlierPrice: { cost: top, quantity: bottom } };
    }),
  });
}

/** A day whose cost is near its target, so that both sides of it come up often. */
function randomDay(random: (limit: number) => number): Input {
  const digits = (count: number) => Array.from({ length: count }, () => random(10)).join('');
  const target = random(8) === 0 ? null : `${10 + random(30)}${random(2) === 0 ? '' : `.${random(10)}`}`;
  const sales = Array.from({ length: random(6) }, (): Sale => {
    const revenue = 100 + random(5000);
    const cost = random(5) === 0 ? null : `${Math.floor((revenue * (5 + random(40))) / 100)}.${digits(random(11)) || '0'}`;
    return { revenue: random(12) === 0 ? `-${revenue}` : `${revenue}.${digits(2)}`, cost };
  });
  const items = ['oil', 'flour', 'egg', 'salt'].slice(random(4)).map((item): Item => {
    const [quantity, price] = [1 + random(9000), 10 + random(400)];
    const earlier = Math.max(1, price + random(60) - 40);
    return { item, quantity: `${Math.floor(quantity / 1000)}.${String(quantity % 1000).padStart(3, '0')}`, cost: `${Math.floor((quantity * price) / 1000)}.${digits(10)}`, earlierPrice: random(6) === 0 ? null : `${earlier}.${digits(random(9)) || '0'}` };
  });
  return { target, sales, items };
}

test('agrees with fractions on two thousand random days', async ({ checkout, stock }) => {
  expect(stock.system.hasExited).toBe(false);
  const random = createRandom(101_013);
  const days = Array.from({ length: 2000 }, () => randomDay(random));
  const exact = days.map(toExact);
  const count = (isWanted: (day: ExactDay) => boolean) => exact.filter(isWanted).length;
  expect(count(({ overspend }) => overspend !== null && overspend.top > 0n), 'overspent').toBeGreaterThan(300);
  expect(count(({ overspend }) => overspend !== null && overspend.top < 0n), 'saved').toBeGreaterThan(300);
  expect(count(({ causes }) => causes.length > 1), 'with several causes').toBeGreaterThan(50);
  expect(count(({ revenueWithoutCost }) => revenueWithoutCost.top !== 0n), 'incomplete').toBeGreaterThan(300);
  expect(count(({ deviation }) => deviation !== null), 'with a deviation').toBeGreaterThan(300);

  expect(await calculate(checkout.directory, NAME, days)).toEqual(exact.map(toAnswer));
});

test('the counting of these scenarios agrees with numbers counted by hand', () => {
  expect(CASES.map(({ input }) => toAnswer(toExact(input)))).toEqual(CASES.map(({ answer }) => answer));
  expect([percent(fraction('-0.04')), percent(fraction('-0.05')), kopecks(fraction('-0.005')), kopecks(fraction('1234'))]).toEqual(['0', '-0.1', '-0.01', '1234.00']);
});
