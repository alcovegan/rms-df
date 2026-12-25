import { calculate, REFUSED } from '../../support/calculations.js';
import { compareExactly } from '../../support/exact-orders.js';
import { createRandom, type ExactLine, randomLine, randomQuantity } from '../../support/exact-stock.js';
import { expect, test } from '../../support/stock-system.js';

/** The calculation `order-comparison` by its name: what has come against what was ordered and agreed. */
test.describe.configure({ mode: 'default', timeout: 60_000 });

const NAME = 'order-comparison';

const line = (item: string, quantity: string, price: string): ExactLine => ({ item, quantity, price });
const came = (price: string, quantity: string, priceDifference: string) => ({ price, quantity, priceDifference });

interface Case {
  readonly what: string;
  readonly ordered: readonly ExactLine[];
  readonly received: readonly ExactLine[];
  readonly expected: { readonly items: object; readonly notOrdered?: object; readonly overpaid: string };
}

const CHICKEN = line('chicken', '10', '350');

/** Counted by hand from the words of the contract. */
const CASES: readonly Case[] = [
  {
    what: 'S1',
    ordered: [CHICKEN],
    received: [line('chicken', '9.5', '360')],
    expected: { items: { chicken: { received: '9.5', quantityDifference: '-0.5', prices: [came('360', '9.5', '10')], overpaid: '95' } }, overpaid: '95' },
  },
  {
    what: 'everything as agreed, written in another way',
    ordered: [line('chicken', '10.000', '350.00')],
    received: [line('chicken', '10.0', '350.0')],
    expected: { items: { chicken: { received: '10', quantityDifference: '0', prices: [came('350', '10', '0')], overpaid: '0' } }, overpaid: '0' },
  },
  {
    what: 'nothing has come',
    ordered: [CHICKEN],
    received: [],
    expected: { items: { chicken: { received: '0', quantityDifference: '-10', prices: [], overpaid: '0' } }, overpaid: '0' },
  },
  {
    what: 'more and cheaper: less than agreed is below zero',
    ordered: [CHICKEN],
    received: [line('chicken', '12', '340.5')],
    expected: { items: { chicken: { received: '12', quantityDifference: '2', prices: [came('340.5', '12', '-9.5')], overpaid: '-114' } }, overpaid: '-114' },
  },
  {
    what: 'for nothing',
    ordered: [CHICKEN],
    received: [line('chicken', '1', '0')],
    expected: { items: { chicken: { received: '1', quantityDifference: '-9', prices: [came('0', '1', '-350')], overpaid: '-350' } }, overpaid: '-350' },
  },
  {
    what: 'several receipts: equal prices are one, in the order in which they first came',
    ordered: [CHICKEN],
    received: [line('chicken', '4', '360'), line('chicken', '2', '345'), line('chicken', '1', '360.00'), line('chicken', '0.5', '350')],
    // 5 x 10 - 2 x 5 = 40
    expected: {
      items: { chicken: { received: '7.5', quantityDifference: '-2.5', prices: [came('360', '5', '10'), came('345', '2', '-5'), came('350', '0.5', '0')], overpaid: '40' } },
      overpaid: '40',
    },
  },
  {
    what: 'dearer and cheaper by the same sum: both prices stay, together nothing',
    ordered: [CHICKEN],
    received: [line('chicken', '5', '340'), line('chicken', '5', '360')],
    expected: { items: { chicken: { received: '10', quantityDifference: '0', prices: [came('340', '5', '-10'), came('360', '5', '10')], overpaid: '0' } }, overpaid: '0' },
  },
  {
    what: 'several items, one of them never came, and one nobody has ordered: its money is not in the sum',
    ordered: [CHICKEN, line('egg', '30', '12'), line('oil', '2', '250')],
    received: [line('garlic', '1', '200'), line('egg', '30', '11.5'), line('chicken', '10', '351'), line('garlic', '0.5', '210'), line('garlic', '0.25', '200')],
    expected: {
      items: {
        chicken: { received: '10', quantityDifference: '0', prices: [came('351', '10', '1')], overpaid: '10' },
        egg: { received: '30', quantityDifference: '0', prices: [came('11.5', '30', '-0.5')], overpaid: '-15' },
        oil: { received: '0', quantityDifference: '-2', prices: [], overpaid: '0' },
      },
      notOrdered: { garlic: { received: '1.75', prices: [{ price: '200', quantity: '1.25' }, { price: '210', quantity: '0.5' }] } },
      overpaid: '-5',
    },
  },
  {
    what: 'nothing was ordered at all',
    ordered: [],
    received: [line('garlic', '1', '200')],
    expected: { items: {}, notOrdered: { garlic: { received: '1', prices: [{ price: '200', quantity: '1' }] } }, overpaid: '0' },
  },
  {
    what: 'a tenth and two tenths, and a gram for a kopeck more',
    ordered: [line('saffron', '0.3', '0.29'), line('salt', '0.001', '0.01')],
    received: [line('saffron', '0.1', '0.3'), line('saffron', '0.2', '0.3'), line('salt', '0.001', '0.02')],
    expected: {
      items: {
        saffron: { received: '0.3', quantityDifference: '0', prices: [came('0.3', '0.3', '0.01')], overpaid: '0.003' },
        salt: { received: '0.001', quantityDifference: '0', prices: [came('0.02', '0.001', '0.01')], overpaid: '0.00001' },
      },
      overpaid: '0.00301',
    },
  },
  {
    what: 'the largest numbers: 9999999.98 x 999999.999',
    ordered: [line('gold', '0.001', '0.01')],
    received: [line('gold', '999999.999', '9999999.99')],
    expected: {
      items: { gold: { received: '999999.999', quantityDifference: '999999.998', prices: [came('9999999.99', '999999.999', '9999999.98')], overpaid: '9999999970000.00002' } },
      overpaid: '9999999970000.00002',
    },
  },
];

test('gives the numbers counted by hand', async ({ checkout, stock }) => {
  expect(stock.system.hasExited).toBe(false); // it has installed the packages of the checkout

  const results = await calculate(checkout.directory, NAME, CASES.map(({ ordered, received }) => ({ ordered, received })));

  if (!Array.isArray(results)) throw new Error('Expected one answer for every case');
  for (const [index, { what, expected }] of CASES.entries()) expect.soft(results[index], what).toEqual({ notOrdered: {}, ...expected });
});

test('refuses an item that is ordered twice', async ({ checkout, stock }) => {
  expect(stock.system.hasExited).toBe(false);
  const twice = { ordered: [CHICKEN, line('egg', '1', '12'), line('chicken', '1', '350')], received: [] };
  const receivedTwice = { ordered: [CHICKEN], received: [CHICKEN, CHICKEN] };

  expect(await calculate(checkout.directory, NAME, [twice, receivedTwice])).toEqual([
    REFUSED,
    { items: { chicken: { received: '20', quantityDifference: '10', prices: [came('350', '20', '0')], overpaid: '0' } }, notOrdered: {}, overpaid: '0' },
  ]);
});

const ITEMS = ['chicken', 'egg', 'oil', 'garlic', 'salt'];

/** Few prices, so that equal ones meet, and every now and then any number at all. */
function randomOrder(random: (limit: number) => number): { ordered: ExactLine[]; received: ExactLine[] } {
  const price = () => `${100 + random(3)}.${random(3)}${random(2) * 5}`;
  const next = (item: string): ExactLine =>
    random(8) === 0 ? { item, ...randomLine(random) } : { item, quantity: randomQuantity(random, 20), price: price() };
  return {
    ordered: ITEMS.filter(() => random(3) > 0).map(next),
    received: Array.from({ length: random(9) }, () => next(ITEMS[random(ITEMS.length)] ?? '')),
  };
}

test('agrees with whole numbers on six hundred random orders', async ({ checkout, stock }) => {
  expect(stock.system.hasExited).toBe(false);
  const random = createRandom(60_606);
  const orders = Array.from({ length: 600 }, () => randomOrder(random));
  const expected = orders.map(({ ordered, received }) => compareExactly(ordered, received));
  const items = expected.flatMap((comparison) => Object.values(comparison.items));
  const count = {
    'cheaper together': expected.filter(({ overpaid }) => overpaid.startsWith('-')).length,
    'with something that nobody has ordered': expected.filter(({ notOrdered }) => Object.keys(notOrdered).length > 0).length,
    'without an ordered item': expected.filter((comparison) => Object.values(comparison.items).some(({ prices }) => prices.length === 0)).length,
    'with two prices of one item': items.filter(({ prices }) => prices.length > 1).length,
  };
  for (const [what, times] of Object.entries(count)) expect(times, `orders ${what}`).toBeGreaterThan(60);

  expect(await calculate(checkout.directory, NAME, orders)).toEqual(expected);
});

test('the counting of these scenarios agrees with the numbers counted by hand', () => {
  for (const { what, ordered, received, expected } of CASES) expect.soft(compareExactly(ordered, received), what).toEqual({ notOrdered: {}, ...expected });
  expect(() => compareExactly([CHICKEN, CHICKEN], [])).toThrow(/twice/);
});
