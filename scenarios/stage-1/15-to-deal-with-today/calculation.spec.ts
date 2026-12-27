import { calculate } from '../../support/calculations.js';
import { answerOfRise, type AnsweredRise, type GivenReceipt } from '../../support/exact-price-rises.js';
import { createRandom, multiplyExact } from '../../support/exact-stock.js';
import { expect, test } from '../../support/stock-system.js';

/** The calculation `price-rises` by its name: whether the receipts of one item say that it has become dearer. */
test.describe.configure({ mode: 'default', timeout: 60_000 });

const NAME = 'price-rises';

/** `120r`: somebody has reviewed a rise that ended with this receipt. 10 kg each, unless told otherwise: `120x5`. */
function came(...prices: readonly string[]): GivenReceipt[] {
  return prices.map((text) => {
    const [price = '', quantity = '10'] = text.replace('r', '').split('x');
    return { cost: multiplyExact(price, quantity), quantity, isReviewed: text.includes('r') };
  });
}
/** So much money for so much: `320/3`. */
function paid(...receipts: readonly string[]): GivenReceipt[] {
  return receipts.map((text) => {
    const [cost = '', quantity = ''] = text.split('/');
    return { cost, quantity, isReviewed: false };
  });
}
const rise = (first: number, earlierPrice: string, price: string, percent: string, extraCost: string): AnsweredRise => ({ first, earlierPrice, price, percent, extraCost });

/** Counted by hand from the words of the contract. */
const CASES: readonly { readonly what: string; readonly receipts: readonly GivenReceipt[]; readonly rise: AnsweredRise | null }[] = [
  { what: 'nothing has come', receipts: [], rise: null },
  { what: 'the first receipt has nothing to be compared with', receipts: came('340'), rise: null },
  { what: 'chicken from 340 to 386: 13.5 %, and 38 kg of it were 1 748 dearer', receipts: came('340', '386x38'), rise: rise(1, '340.00', '386.00', '13.5', '1748.00') },
  { what: 'exactly 10 % is no rise', receipts: came('100', '110'), rise: null },
  { what: 'a kopeck more than 10 % is one, although it is shown as 10 %', receipts: came('100', '110.01'), rise: rise(1, '100.00', '110.01', '10', '100.10') },
  { what: 'the border lies between two kopecks: 366.66 is below 110 % of 333.33', receipts: came('333.33', '366.66'), rise: null },
  { what: 'and 366.67 is above it', receipts: came('333.33', '366.67'), rise: rise(1, '333.33', '366.67', '10', '333.40') },
  { what: 'small steps of 9 % are none, however far they lead', receipts: came('100', '109', '118', '128'), rise: null },
  { what: 'later receipts at the new price belong to the rise', receipts: came('100', '120', '120x5', '118x2'), rise: rise(1, '100.00', '118.00', '18', '336.00') },
  { what: 'a further rise inside of it does not begin a new one: the earlier price stays', receipts: came('100', '120', '150'), rise: rise(1, '100.00', '150.00', '50', '700.00') },
  { what: 'a little cheaper, but still a kopeck above the border', receipts: came('100', '120', '110.01'), rise: rise(1, '100.00', '110.01', '10', '300.10') },
  { what: 'fallen to exactly 10 % above the earlier price: gone', receipts: came('100', '120', '110'), rise: null },
  { what: 'fallen back: gone', receipts: came('100', '120', '101'), rise: null },
  { what: 'fallen back and dearer again: a new rise, measured by the receipt before it', receipts: came('100', '120', '105', '120'), rise: rise(3, '105.00', '120.00', '14.3', '150.00') },
  { what: 'fallen back, and then a small step: none, although it is more than 10 % above the very first price', receipts: came('100', '120', '109', '115'), rise: null },
  { what: 'cheaper is no rise', receipts: came('100', '80'), rise: null },
  { what: 'only the receipt right before counts, not a dearer one before it', receipts: came('100', '50', '60'), rise: rise(2, '50.00', '60.00', '20', '100.00') },
  { what: 'what came for nothing is no measure', receipts: came('0', '100'), rise: null },
  { what: 'but the receipt after it is one', receipts: came('0', '100', '120'), rise: rise(2, '100.00', '120.00', '20', '200.00') },
  { what: 'for nothing after a rise: gone', receipts: came('100', '120', '0'), rise: null },
  { what: 'reviewed: nothing is open', receipts: came('100', '120r'), rise: null },
  { what: 'reviewed, and then the same price', receipts: came('100', '120r', '120'), rise: null },
  { what: 'reviewed, and then exactly 10 % more', receipts: came('100', '120r', '132'), rise: null },
  { what: 'reviewed, and then more than 10 % above the reviewed price: a new rise from there', receipts: came('100', '120r', '132.01'), rise: rise(2, '120.00', '132.01', '10', '120.10') },
  { what: 'reviewed at a price that has grown twice: the last one counts from now on', receipts: came('100', '120', '150r', '160'), rise: null },
  { what: 'of two reviews only the last one counts', receipts: came('100', '120r', '140r', '160'), rise: rise(3, '140.00', '160.00', '14.3', '200.00') },
  { what: 'after a review receipt by receipt: 130 and 140 after the reviewed 120 are two small steps', receipts: came('100', '120r', '130', '140'), rise: null },
  { what: 'and 145 after 130 is a rise from 130, not from the reviewed 120', receipts: came('100', '120r', '130', '145'), rise: rise(3, '130.00', '145.00', '11.5', '150.00') },
  { what: 'fallen after a review, and dearer than the receipt before it: a rise, although it is below the reviewed price', receipts: came('100', '120r', '90', '110'), rise: rise(3, '90.00', '110.00', '22.2', '200.00') },
  { what: 'prices that do not end: 320 and then 370 for 3 kg are 50 dearer', receipts: paid('320/3', '370/3'), rise: rise(1, '106.67', '123.33', '15.6', '50.00') },
  { what: 'exactly 10 % between two prices that do not end: 310 and then 341 for 3 kg', receipts: paid('310/3', '341/3'), rise: null },
  { what: 'and a kopeck more for all of it', receipts: paid('310/3', '341.01/3'), rise: rise(1, '103.33', '113.67', '10', '31.01') },
  { what: 'the same border with other quantities: 1 000 for 7 kg and 3 300 for 21', receipts: paid('1000/7', '3300/21'), rise: null },
  { what: 'exactly half a kopeck and half a tenth stay exact although the earlier price does not end', receipts: paid('2/3', '3.005/3'), rise: rise(1, '0.67', '1.00', '50.3', '1.01') },
  { what: 'the money of all receipts is added up before it is rounded', receipts: came('1', '1.25x0.012', '1.25x0.012'), rise: rise(1, '1.00', '1.25', '25', '0.01') },
  { what: 'exactly half a kopeck and exactly half a tenth of a percent go away from zero', receipts: came('100', '110.05x0.1', '110.05x0.1', '112.45x0.1'), rise: rise(1, '100.00', '112.45', '12.5', '3.26') },
  { what: 'the largest numbers stay exact', receipts: came('0.01', '9999999.99x999999.999'), rise: rise(1, '0.01', '9999999.99', '99999999800', '9999999970000.00') },
];

for (const { what, receipts, rise: expected } of CASES) {
  test(what, async ({ checkout, stock }) => {
    expect(stock.system.hasExited).toBe(false); // it has installed the packages of the checkout
    expect(answerOfRise(receipts), 'the fractions of the scenarios say the same').toEqual({ rise: expected });
    expect(await calculate(checkout.directory, NAME, [{ receipts }])).toEqual([{ rise: expected }]);
  });
}

test('two thousand random histories agree with fractions', async ({ checkout, stock }) => {
  expect(stock.system.hasExited).toBe(false);
  const random = createRandom(15);
  const inText = (units: number, places: number) => `${Math.trunc(units / 10 ** places)}.${String(units % 10 ** places).padStart(places, '0')}`;
  const inputs = Array.from({ length: 2_000 }, () => {
    // With one odd quantity for all of them a price seldom ends, and 10 % more money is exactly 10 % more.
    const odd = [undefined, '3', '7', '0.9'][random(4)];
    let units = 1_000 + random(100_000);
    const receipts = Array.from({ length: random(8) }, (): GivenReceipt => {
      // Often right at the border of 10 %, back again, or as it was.
      const next = [units, Math.floor((units * 11) / 10), Math.floor((units * 11) / 10) + 1, Math.round(units * 1.3), Math.round(units / 1.1), Math.round(units / 1.3), 1_000 + 10 * random(10_000)];
      units = random(40) === 0 ? 0 : (next[random(next.length)] ?? units);
      const quantity = odd ?? inText(1 + random(50_000), 3);
      return { cost: odd === undefined ? multiplyExact(inText(units, 2), quantity) : inText(units, 2), quantity, isReviewed: random(6) === 0 };
    });
    return { receipts };
  });
  const expected = inputs.map(({ receipts }) => answerOfRise(receipts));
  const rises = expected.flatMap(({ rise: one }) => one ?? []);
  expect(rises.length, 'there is something to compare').toBeGreaterThan(500);
  expect(rises.filter(({ percent }) => percent === '10').length, 'right above the border').toBeGreaterThan(20);
  expect(inputs.filter(({ receipts }, index) => expected[index]?.rise && receipts.some(({ isReviewed }) => isReviewed)).length, 'after a review').toBeGreaterThan(50);
  const isLater = ({ receipts }: (typeof inputs)[number], index: number) => (expected[index]?.rise?.first ?? 0) > receipts.findLastIndex(({ isReviewed }) => isReviewed) + 1 && receipts.some(({ isReviewed }) => isReviewed);
  expect(inputs.filter(isLater).length, 'some receipts after a review').toBeGreaterThan(20);
  const answers = await calculate(checkout.directory, NAME, inputs);
  if (!Array.isArray(answers)) throw new Error('One answer for every input');
  for (const [index, answer] of answers.entries()) expect(answer, JSON.stringify(inputs[index])).toEqual(expected[index]);
});
