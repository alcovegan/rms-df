import { calculate, REFUSED } from '../../support/calculations.js';
import {
  createRandom,
  type ExactCountDocument,
  type ExactDocument,
  type ExactLine,
  exactSum,
  exactWarehouse,
  inKopecks,
  multiplyExact,
  randomQuantity,
} from '../../support/exact-stock.js';
import { expect, test } from '../../support/stock-system.js';

/** The calculation `warehouse-counts` by its name: what a count finds, and what is there afterwards. */
test.describe.configure({ mode: 'default', timeout: 60_000 });

const NAME = 'warehouse-counts';

type Document = ExactDocument | ExactCountDocument;

const line = (item: string, quantity: string, price: string): ExactLine => ({ item, quantity, price });
const opening = (...lines: ExactLine[]): Document => ({ kind: 'stocktake', lines });
const receipt = (...lines: ExactLine[]): Document => ({ kind: 'goods_receipt', lines });
const amounts = (quantities: Readonly<Record<string, string>>) => Object.entries(quantities).map(([item, quantity]) => ({ item, quantity }));
const cooking = (item: string, quantity: string, output: string, ingredients: Readonly<Record<string, string>>): Document => ({
  kind: 'cooking',
  item,
  quantity,
  recipe: { output, ingredients: amounts(ingredients) },
});
const sale = (quantity: string, ingredients: Readonly<Record<string, string>>, output = '1'): Document => ({
  kind: 'sale',
  quantity,
  recipe: { output, ingredients: amounts(ingredients) },
});
const count = (quantities: Readonly<Record<string, string>>): Document => ({ kind: 'stock_count', lines: amounts(quantities) });
const row = (quantity: string, cost: string, averagePrice: string | null) => ({ quantity, cost, averagePrice });
const found = (bookQuantity: string, quantityDifference: string, costDifference: string) => ({ bookQuantity, quantityDifference, costDifference });

interface Case {
  readonly what: string;
  readonly documents: readonly Document[];
  readonly items: Readonly<Record<string, object>>;
  readonly sales?: readonly (string | null)[];
  readonly difference?: string;
  readonly counts: readonly Readonly<Record<string, object>>[];
}

/** S4 before the count: 14.5 kg for 5120, and 70 portions have taken 10.5 kg of them for 5120 x 10.5 / 14.5 = 3707.5862068966. */
const FOUR_KILOGRAMS = [opening(line('chicken', '5', '340')), receipt(line('chicken', '9.5', '360')), sale('70', { chicken: '0.15' })];
/** 3 l for 200: the average is 66.666… and never ends. */
const THREE_LITRES = [receipt(line('oil', '1', '100'), line('oil', '2', '50'))];

/** Counted by hand from the words of the contract. */
const CASES: readonly Case[] = [
  { what: 'nothing at all', documents: [], items: {}, counts: [] },
  { what: 'a warehouse that nobody has counted', documents: [receipt(line('oil', '2', '100'))], items: { oil: row('2', '200.00', '100.00') }, counts: [] },
  {
    what: 'S4: 0.8 kg are missing',
    documents: [...FOUR_KILOGRAMS, count({ chicken: '3.2' })],
    // 1412.4137931034 were left, a fifth of it is 282.4827586207.
    items: { chicken: row('3.2', '1129.93', '353.10') },
    sales: ['3707.59'],
    counts: [{ chicken: found('4', '-0.8', '-282.48') }],
  },
  {
    what: 'half a kilogram too much comes at the same average: 5120 / 14.5 x 0.5 = 176.5517241379',
    documents: [...FOUR_KILOGRAMS, count({ chicken: '4.5' })],
    items: { chicken: row('4.5', '1588.97', '353.10') },
    sales: ['3707.59'],
    counts: [{ chicken: found('4', '0.5', '176.55') }],
  },
  {
    what: 'exactly what the books say',
    documents: [...FOUR_KILOGRAMS, count({ chicken: '4' })],
    items: { chicken: row('4', '1412.41', '353.10') },
    sales: ['3707.59'],
    counts: [{ chicken: found('4', '0', '0.00') }],
  },
  {
    what: 'nothing is left: all of the money is missing',
    documents: [...THREE_LITRES, count({ oil: '0' })],
    items: { oil: row('0', '0.00', null) },
    counts: [{ oil: found('3', '-3', '-200.00') }],
  },
  {
    what: 'nothing was there and nothing is found',
    documents: [...THREE_LITRES, sale('1', { oil: '3' }), count({ oil: '0' })],
    items: { oil: row('0', '0.00', null) },
    sales: ['200.00'],
    counts: [{ oil: found('0', '0', '0.00') }],
  },
  {
    what: 'something is found after nothing was left: at the last average price, 200 / 3 x 1.5',
    documents: [...THREE_LITRES, count({ oil: '0' }), count({ oil: '1.5' })],
    items: { oil: row('1.5', '100.00', '66.67') },
    counts: [{ oil: found('3', '-3', '-200.00') }, { oil: found('0', '1.5', '100.00') }],
  },
  {
    what: 'more was sold than there was: the minus is closed with its own money, and 1.5 l come at the last average',
    documents: [receipt(line('oil', '1', '100')), sale('1', { oil: '3' }), count({ oil: '1.5' })],
    items: { oil: row('1.5', '150.00', '100.00') },
    sales: ['300.00'],
    counts: [{ oil: found('-2', '3.5', '350.00') }],
  },
  {
    what: 'more was sold than there was, and nothing is found',
    documents: [receipt(line('oil', '1', '100')), sale('1', { oil: '3' }), count({ oil: '0' })],
    items: { oil: row('0', '0.00', null) },
    sales: ['300.00'],
    counts: [{ oil: found('-2', '2', '200.00') }],
  },
  {
    what: 'a minus that a count has closed does not wait for a receipt any more: no difference',
    documents: [receipt(line('oil', '1', '100')), sale('1', { oil: '3' }), count({ oil: '1' }), receipt(line('oil', '1', '200'))],
    items: { oil: row('2', '300.00', '150.00') },
    sales: ['300.00'],
    counts: [{ oil: found('-2', '3', '300.00') }],
  },
  {
    what: 'a receipt closes a part of the minus at another price, the count closes the rest with the money that it still has',
    documents: [receipt(line('oil', '1', '100')), sale('1', { oil: '4' }), receipt(line('oil', '1', '130')), count({ oil: '2' })],
    // -3 l for -300 become -2 l for -200. The last average stays 100: the receipt has left nothing above zero.
    items: { oil: row('2', '200.00', '100.00') },
    sales: ['400.00'],
    difference: '30.00',
    counts: [{ oil: found('-2', '4', '400.00') }],
  },
  {
    what: 'counted as nothing at 340 at the beginning: that is the price of what is found later',
    documents: [opening(line('oil', '0', '340')), count({ oil: '2' }), sale('1', { oil: '3' })],
    items: { oil: row('-1', '-340.00', '340.00') },
    sales: ['1020.00'],
    counts: [{ oil: found('0', '2', '680.00') }],
  },
  {
    what: 'goods that have come for nothing are found for nothing',
    documents: [receipt(line('oil', '1', '0')), count({ oil: '3' })],
    items: { oil: row('3', '0.00', '0.00') },
    counts: [{ oil: found('1', '2', '0.00') }],
  },
  {
    // A cooking has needed 0.001 x 0.001 / 999999.999 of it, and that is nothing after ten places.
    what: 'nobody has ever known a price',
    documents: [cooking('sauce', '0.001', '999999.999', { salt: '0.001' }), count({ salt: '5' })],
    items: { salt: row('5', '0.00', '0.00'), sauce: row('0.001', '0.00', '0.00') },
    counts: [{ salt: found('0', '5', '0.00') }],
  },
  {
    // 3 l for 200, and 2.9999999999 of them are sold for 199.9999999933. The crumb of 0.0000000001 l is worth 0.0000000067: 67 a litre.
    what: 'the price is the last average and never the one of a crumb: 200 / 3 x 999.9999999999 and not 67 000',
    documents: [...THREE_LITRES, sale('8.9999999997', { oil: '1' }, '3'), count({ oil: '1000' })],
    items: { oil: row('1000', '66666.67', '66.67') },
    sales: ['200.00'],
    counts: [{ oil: found('0.0000000001', '999.9999999999', '66666.67') }],
  },
  {
    what: 'after a shortage everything goes on at the same average',
    documents: [receipt(line('oil', '10', '100')), receipt(line('oil', '10', '200')), count({ oil: '15' }), sale('1', { oil: '10' }), receipt(line('oil', '5', '250'))],
    // 20 l for 3000, 15 l for 2250, 5 l for 750, 10 l for 2000.
    items: { oil: row('10', '2000.00', '200.00') },
    sales: ['1500.00'],
    counts: [{ oil: found('20', '-5', '-750.00') }],
  },
  {
    what: 'what is found does not change the last average, although another price would come out of a receipt',
    documents: [receipt(line('oil', '2', '100')), count({ oil: '3' }), sale('1', { oil: '5' })],
    items: { oil: row('-2', '-200.00', '100.00') },
    sales: ['500.00'],
    counts: [{ oil: found('2', '1', '100.00') }],
  },
  {
    what: 'several items in one count, and the ones that nobody has counted stay as they are',
    documents: [opening(line('oil', '5', '100'), line('salt', '2', '10'), line('egg', '30', '12')), count({ egg: '31', oil: '4' })],
    items: { oil: row('4', '400.00', '100.00'), salt: row('2', '20.00', '10.00'), egg: row('31', '372.00', '12.00') },
    counts: [{ oil: found('5', '-1', '-100.00'), egg: found('30', '1', '12.00') }],
  },
  {
    what: 'less was found than a cooking then needs: it takes the rest at the last average',
    documents: [opening(line('oil', '10', '100')), count({ oil: '5' }), cooking('sauce', '8', '8', { oil: '8' })],
    items: { oil: row('-3', '-300.00', '100.00'), sauce: row('8', '800.00', '100.00') },
    counts: [{ oil: found('10', '-5', '-500.00') }],
  },
  {
    what: 'a sale and a count together leave too little: without both there were ten, so the cooking takes at the last average',
    documents: [opening(line('oil', '10', '100')), sale('1', { oil: '6' }), count({ oil: '3' }), cooking('sauce', '8', '8', { oil: '8' })],
    items: { oil: row('-5', '-500.00', '100.00'), sauce: row('8', '800.00', '100.00') },
    sales: ['600.00'],
    counts: [{ oil: found('4', '-1', '-100.00') }],
  },
  {
    what: 'more was found, and then a sale has taken it away: without the sale there would be enough',
    documents: [opening(line('oil', '5', '100')), count({ oil: '9' }), sale('1', { oil: '6' }), cooking('sauce', '8', '8', { oil: '8' })],
    items: { oil: row('-5', '-500.00', '100.00'), sauce: row('8', '800.00', '100.00') },
    sales: ['600.00'],
    counts: [{ oil: found('5', '4', '400.00') }],
  },
  {
    what: 'more was found, and that is enough for a cooking',
    documents: [opening(line('oil', '5', '100')), count({ oil: '10' }), cooking('sauce', '8', '8', { oil: '8' }), count({ sauce: '7' })],
    items: { oil: row('2', '200.00', '100.00'), sauce: row('7', '700.00', '100.00') },
    counts: [{ oil: found('5', '5', '500.00') }, { sauce: found('8', '-1', '-100.00') }],
  },
  {
    what: 'exactly half a kopeck goes away from zero, a shortage too',
    documents: [receipt(line('oil', '1', '0.01')), count({ oil: '0.5' })],
    items: { oil: row('0.5', '0.01', '0.01') },
    counts: [{ oil: found('1', '-0.5', '-0.01') }],
  },
  {
    what: 'a sale from before the first document has taken nothing, so nothing is missing because of it',
    documents: [sale('1', { oil: '1' }), opening(line('oil', '5', '100')), count({ oil: '5' })],
    items: { oil: row('5', '500.00', '100.00') },
    sales: [null],
    counts: [{ oil: found('5', '0', '0.00') }],
  },
];

test('gives the numbers counted by hand', async ({ checkout, stock }) => {
  expect(stock.system.hasExited).toBe(false); // it has installed the packages of the checkout

  const results = await calculate(checkout.directory, NAME, CASES.map(({ documents }) => ({ documents })));

  if (!Array.isArray(results)) throw new Error('Expected one answer for every case');
  for (const [index, { what, items, sales = [], difference = '0.00', counts }] of CASES.entries()) {
    expect.soft(results[index], what).toEqual({ items, sales: sales.map((cost) => ({ cost })), difference, counts });
  }
});

test('refuses to count what no document has touched, and a cooking that never had enough', async ({ checkout, stock }) => {
  expect(stock.system.hasExited).toBe(false);
  const impossible: readonly (readonly Document[])[] = [
    [count({ oil: '1' })],
    [count({ oil: '0' })],
    [opening(line('oil', '1', '100')), count({ oil: '1', salt: '1' })],
    // Only the till has named it.
    [opening(line('oil', '1', '100')), sale('1', { salt: '1' }), count({ salt: '1' })],
    // First counted, then opened.
    [count({ oil: '1' }), opening(line('oil', '1', '100'))],
    [receipt(line('oil', '1', '100')), count({ oil: '1' }), opening(line('oil', '1', '100'))],
    // Neither before the count nor after it.
    [opening(line('oil', '5', '100')), count({ oil: '7' }), cooking('sauce', '8', '8', { oil: '8' })],
    // With a sale on top it is still not enough.
    [opening(line('oil', '5', '100')), sale('1', { oil: '2' }), count({ oil: '7' }), cooking('sauce', '8', '8', { oil: '8' })],
    // The server may have accepted these four, one after the other in another order. Here nobody can tell.
    [opening(line('oil', '10', '100')), cooking('sauce', '9', '9', { oil: '9' }), count({ oil: '1' }), cooking('sauce', '8', '8', { oil: '8' })],
  ];

  expect(await calculate(checkout.directory, NAME, impossible.map((documents) => ({ documents })))).toEqual(impossible.map(() => REFUSED));
});

test('the earlier calculations know nothing about counts', async ({ checkout, stock }) => {
  expect(stock.system.hasExited).toBe(false);
  const goods = [receipt(line('oil', '1', '100'))];
  const documents = [...goods, count({ oil: '1' })];
  const items = { oil: row('1', '100.00', '100.00') };

  expect(await calculate(checkout.directory, 'warehouse-stock', [{ documents: goods }, { documents }])).toEqual([{ items }, REFUSED]);
  expect(await calculate(checkout.directory, 'warehouse-sales', [{ documents: goods }, { documents }])).toEqual([{ items, sales: [], difference: '0.00' }, REFUSED]);
  const movements = [{ kind: 'goods_receipt', quantity: '1', price: '100' }, { kind: 'stock_count', quantity: '1', price: '100' }];
  expect(await calculate(checkout.directory, 'stock-balance', [{ movements }])).toEqual([REFUSED]);
});

/** A warehouse that is counted every now and then, and that has sold more than it had now and then. */
function randomDocuments(random: (limit: number) => number, refused: Document[][]): Document[] {
  const goods = ['oil', 'garlic', 'egg'];
  const price = () => `${random(500)}.${10 + random(90)}`;
  const documents: Document[] = [];
  if (random(2) === 0) documents.push(sale(randomQuantity(random, 3), { oil: randomQuantity(random, 2), egg: randomQuantity(random, 2) }));
  documents.push(opening(...goods.map((item) => line(item, random(5) === 0 ? '0' : randomQuantity(random, 20), price()))));
  for (let step = 0; step < 6 + random(14); step += 1) {
    const kind = random(12);
    const books = exactWarehouse(documents).items;
    if (kind < 3) {
      documents.push(receipt(...goods.filter(() => random(3) > 0).concat('oil').map((item) => line(item, randomQuantity(random, 6), price()))));
    } else if (kind < 5) {
      const next = cooking('garlic oil', randomQuantity(random, 3), randomQuantity(random, 4), { oil: randomQuantity(random, 2), garlic: randomQuantity(random, 1) });
      if (isPossible([...documents, next])) documents.push(next);
      else refused.push([...documents, next]);
    } else if (kind < 9) {
      const ingredients = { oil: randomQuantity(random, 3), ...(random(2) === 0 ? { 'garlic oil': randomQuantity(random, 2) } : { egg: randomQuantity(random, 4) }) };
      documents.push(sale(randomQuantity(random, 5), ingredients, randomQuantity(random, 3)));
    } else {
      const quantities = [...books].filter(() => random(3) > 0).map(([item, { quantity }]) => [item, countedLike(quantity, random)] as const);
      if (quantities.length > 0) documents.push(count(Object.fromEntries(quantities)));
    }
  }
  return documents;
}

/** Nothing, exactly the figure of the books if somebody can type it, or anything. */
function countedLike(quantity: string, random: (limit: number) => number): string {
  const kind = random(6);
  if (kind === 0) return '0';
  if (kind === 1 && /^\d+(\.\d{1,3})?$/.test(quantity)) return quantity;
  return randomQuantity(random, 25);
}

function isPossible(documents: readonly Document[]): boolean {
  try {
    exactWarehouse(documents);
    return true;
  } catch {
    // This is how the calculation says that something is missing.
    return false;
  }
}

test('agrees with whole numbers on six hundred random warehouses', async ({ checkout, stock }) => {
  expect(stock.system.hasExited).toBe(false);
  const random = createRandom(90_912);
  const refused: Document[][] = [];
  const warehouses = Array.from({ length: 600 }, () => randomDocuments(random, refused));
  expect(refused.length, 'cookings that never had enough').toBeGreaterThan(60);
  const seen = { shortages: 0, surpluses: 0, agreed: 0, 'from below zero': 0, cooked: 0, 'below zero at the end': 0 };
  const expected = warehouses.map((documents) => {
    const { items, sales, difference, counts } = exactWarehouse(documents);
    const all = counts.flatMap((one) => [...one.values()]);
    const stocked = [...items.values()].map(({ cost }) => cost);
    const sold = sales.flatMap(({ taken }) => taken.map(({ cost }) => cost));
    const lines = documents.flatMap((document) => (document.kind === 'stocktake' || document.kind === 'goods_receipt' ? document.lines : []));
    const brought = lines.map(({ quantity, price }) => multiplyExact(quantity, price));
    // Shortages are surpluses below zero here.
    expect(exactSum([...stocked, ...sold, difference]), 'the counting of the scenario itself loses nothing').toBe(exactSum([...brought, ...all.map(({ costDifference }) => costDifference)]));
    seen.shortages += Number(all.some(({ quantityDifference }) => quantityDifference.startsWith('-')));
    seen.surpluses += Number(all.some(({ quantityDifference }) => /^\d*[1-9]/.test(quantityDifference)));
    seen.agreed += Number(all.some(({ quantityDifference }) => quantityDifference === '0'));
    seen['from below zero'] += Number(all.some(({ bookQuantity }) => bookQuantity.startsWith('-')));
    seen.cooked += Number(documents.some(({ kind }) => kind === 'cooking'));
    seen['below zero at the end'] += Number([...items.values()].some(({ quantity }) => quantity.startsWith('-')));
    return {
      items: Object.fromEntries([...items].map(([item, { quantity, cost, averagePrice }]) => [item, row(quantity, inKopecks(cost), averagePrice)])),
      sales: sales.map(({ cost }) => ({ cost: cost === null ? null : inKopecks(cost) })),
      difference: inKopecks(difference),
      counts: counts.map((one) =>
        Object.fromEntries([...one].map(([item, { bookQuantity, quantityDifference, costDifference }]) => [item, found(bookQuantity, quantityDifference, inKopecks(costDifference))])),
      ),
    };
  });
  for (const [what, times] of Object.entries(seen)) expect(times, `warehouses with ${what}`).toBeGreaterThan(60);

  const results = await calculate(checkout.directory, NAME, [...warehouses, ...refused].map((documents) => ({ documents })));

  expect(results).toEqual([...expected, ...refused.map(() => REFUSED)]);
});

test('the counting of these scenarios agrees with the numbers counted by hand', () => {
  for (const { what, documents, items, sales = [], difference = '0.00', counts } of CASES) {
    const exact = exactWarehouse(documents);
    const rows = [...exact.items].map(([item, { quantity, cost, averagePrice }]) => [item, row(quantity, inKopecks(cost), averagePrice)]);
    expect.soft(Object.fromEntries(rows), what).toEqual(items);
    expect.soft(exact.sales.map(({ cost }) => cost && inKopecks(cost)), what).toEqual(sales);
    expect.soft(inKopecks(exact.difference), what).toBe(difference);
    const differences = exact.counts.map((one) =>
      Object.fromEntries([...one].map(([item, { bookQuantity, quantityDifference, costDifference }]) => [item, found(bookQuantity, quantityDifference, inKopecks(costDifference))])),
    );
    expect.soft(differences, what).toEqual(counts);
  }
  // Every digit of S4.
  const [chicken] = exactWarehouse([...FOUR_KILOGRAMS, count({ chicken: '3.2' })]).counts;
  expect(chicken?.get('chicken')).toEqual(found('4', '-0.8', '-282.4827586207'));
});
