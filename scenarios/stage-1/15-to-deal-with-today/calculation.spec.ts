import { calculate } from '../../support/calculations.js';
import { answerOfRise, type AnsweredRise, type GivenReceipt } from '../../support/exact-price-rises.js';
import { createRandom } from '../../support/exact-stock.js';
import { expect, test } from '../../support/stock-system.js';

/** The calculation `price-rises` by its name: whether the receipts of one item say that it has become dearer. */
test.describe.configure({ mode: 'default', timeout: 60_000 });

const NAME = 'price-rises';

/** `120r`: somebody has reviewed a rise that ended with this receipt. 10 kg each, unless told otherwise. */
function came(...prices: readonly string[]): GivenReceipt[] {
  return prices.map((text) => {
    const [price = '', quantity = '10'] = text.replace('r', '').split('x');
    return { price, quantity, isReviewed: text.includes('r') };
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

/**
 * Nobody has said whether only the next receipt is compared with the reviewed price or every later one. The histories in
 * which that makes a difference are left out.
 */
function isSettled(receipts: readonly GivenReceipt[]): boolean {
  const reviewed = receipts.findLastIndex(({ isReviewed }) => isReviewed);
  const baseline = receipts[reviewed];
  if (!baseline) return true;
  const isAbove = (one: GivenReceipt) => answerOfRise([{ ...baseline, isReviewed: false }, { ...one, isReviewed: false }]).rise !== null;
  const start = receipts.findLastIndex((one, place) => place <= reviewed || !isAbove(one)) + 1;
  const { rise: always } = answerOfRise([baseline, ...receipts.slice(start)]);
  const { rise: usual } = answerOfRise(receipts);
  return JSON.stringify(usual) === JSON.stringify(always && { ...always, first: start });
}

test('two thousand random histories agree with fractions', async ({ checkout, stock }) => {
  expect(stock.system.hasExited).toBe(false);
  const random = createRandom(15);
  const inText = (units: number, places: number) => `${Math.trunc(units / 10 ** places)}.${String(units % 10 ** places).padStart(places, '0')}`;
  const all = Array.from({ length: 3_000 }, () => {
    let price = 1_000 + random(100_000);
    return Array.from({ length: random(8) }, (): GivenReceipt => {
      // Often right at the border of 10 %, back again, or as it was.
      const next = [price, Math.floor((price * 11) / 10), Math.floor((price * 11) / 10) + 1, Math.round(price * 1.3), Math.round(price / 1.1), Math.round(price / 1.3), 1_000 + random(100_000)];
      price = random(40) === 0 ? 0 : (next[random(next.length)] ?? price);
      return { price: inText(price, 2), quantity: inText(1 + random(50_000), 3), isReviewed: random(6) === 0 };
    });
  });
  const inputs = all.filter(isSettled).slice(0, 2_000).map((receipts) => ({ receipts }));
  expect(inputs.length, 'enough of them are settled').toBe(2_000);
  const expected = inputs.map(({ receipts }) => answerOfRise(receipts));
  const rises = expected.flatMap(({ rise: one }) => one ?? []);
  expect(rises.length, 'there is something to compare').toBeGreaterThan(500);
  expect(rises.filter(({ percent }) => percent === '10').length, 'right above the border').toBeGreaterThan(20);
  expect(inputs.filter(({ receipts }, index) => expected[index]?.rise && receipts.some(({ isReviewed }) => isReviewed)).length, 'after a review').toBeGreaterThan(50);
  const answers = await calculate(checkout.directory, NAME, inputs);
  if (!Array.isArray(answers)) throw new Error('One answer for every input');
  for (const [index, answer] of answers.entries()) expect(answer, JSON.stringify(inputs[index])).toEqual(expected[index]);
});
