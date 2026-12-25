import { calculate, REFUSED } from '../../support/calculations.js';
import {
  createRandom,
  type ExactDocument,
  exactFoodCost,
  type ExactLine,
  exactSum,
  exactWarehouse,
  inKopecks,
  multiplyExact,
  randomQuantity,
} from '../../support/exact-stock.js';
import { expect, test } from '../../support/stock-system.js';

/** The calculation `warehouse-sales` by its name: what a sale takes and costs, below zero too. */
test.describe.configure({ mode: 'default', timeout: 60_000 });

const NAME = 'warehouse-sales';

const line = (item: string, quantity: string, price: string): ExactLine => ({ item, quantity, price });
const opening = (...lines: ExactLine[]): ExactDocument => ({ kind: 'stocktake', lines });
const receipt = (...lines: ExactLine[]): ExactDocument => ({ kind: 'goods_receipt', lines });
const recipeOf = (output: string, ingredients: Readonly<Record<string, string>>) => ({
  output,
  ingredients: Object.entries(ingredients).map(([item, quantity]) => ({ item, quantity })),
});
const cooking = (item: string, quantity: string, output: string, ingredients: Readonly<Record<string, string>>): ExactDocument => ({
  kind: 'cooking',
  item,
  quantity,
  recipe: recipeOf(output, ingredients),
});
const sale = (quantity: string, ingredients: Readonly<Record<string, string>>, output = '1'): ExactDocument => ({
  kind: 'sale',
  quantity,
  recipe: recipeOf(output, ingredients),
});
const row = (quantity: string, cost: string, averagePrice: string | null) => ({ quantity, cost, averagePrice });

interface Case {
  readonly what: string;
  readonly documents: readonly ExactDocument[];
  readonly items: Readonly<Record<string, object>>;
  readonly sales: readonly (string | null)[];
  readonly difference?: string;
}

/** Counted by hand from the words of the contract. */
const CASES: readonly Case[] = [
  { what: 'nothing at all', documents: [], items: {}, sales: [] },
  {
    what: 'S3',
    documents: [opening(line('chicken', '5', '340')), receipt(line('chicken', '9.5', '360')), opening(line('sauce', '2', '300')), sale('10', { chicken: '0.15', sauce: '0.03' })],
    items: { chicken: row('13', '4590.34', '353.10'), sauce: row('1.7', '510.00', '300.00') },
    sales: ['619.66'],
  },
  {
    what: 'S26 before the receipt',
    documents: [opening(line('chicken', '14.5', '353.10')), sale('1', { chicken: '14.5' }), sale('1', { chicken: '0.15' })],
    items: { chicken: row('-0.15', '-52.97', '353.10') },
    sales: ['5119.95', '52.97'],
  },
  {
    what: 'S26 after the receipt: 9.85 kg at exactly 360, and 54 − 52.965 are left for the sale',
    documents: [opening(line('chicken', '14.5', '353.10')), sale('1', { chicken: '14.5' }), sale('1', { chicken: '0.15' }), receipt(line('chicken', '10', '360'))],
    items: { chicken: row('9.85', '3546.00', '360.00') },
    sales: ['5119.95', '52.97'],
    // 54 - 52.965 = 1.035, and half a kopeck goes up.
    difference: '1.04',
  },
  {
    what: 'a sale takes more than there is: everything that is there and the rest at the same average',
    documents: [receipt(line('oil', '1', '100')), sale('1', { oil: '3' })],
    items: { oil: row('-2', '-200.00', '100.00') },
    sales: ['300.00'],
  },
  {
    what: 'a small receipt closes a part of the minus, all of its money goes there',
    documents: [receipt(line('oil', '1', '100')), sale('1', { oil: '4' }), receipt(line('oil', '1', '130'))],
    items: { oil: row('-2', '-200.00', '100.00') },
    sales: ['400.00'],
    difference: '30.00',
  },
  {
    what: 'a receipt closes the minus exactly: nothing is left, and there is no average of nothing',
    documents: [receipt(line('oil', '1', '100')), sale('1', { oil: '4' }), receipt(line('oil', '3', '90'))],
    items: { oil: row('0', '0.00', null) },
    sales: ['400.00'],
    difference: '-30.00',
  },
  {
    what: 'after a minus was closed exactly, the last average is still the one from before',
    documents: [receipt(line('oil', '1', '100')), sale('1', { oil: '4' }), receipt(line('oil', '3', '90')), sale('1', { oil: '1' })],
    items: { oil: row('-1', '-100.00', '100.00') },
    sales: ['400.00', '100.00'],
    difference: '-30.00',
  },
  {
    what: 'two lines of one receipt come one after the other: the first one closes, the second one stays',
    documents: [receipt(line('oil', '1', '100')), sale('1', { oil: '2' }), receipt(line('oil', '1', '120'), line('oil', '1', '150'))],
    items: { oil: row('1', '150.00', '150.00') },
    sales: ['200.00'],
    difference: '20.00',
  },
  {
    what: 'cooked sauce closes a minus of the sauce',
    documents: [opening(line('sauce', '1', '300'), line('oil', '5', '100')), sale('1', { sauce: '2' }), cooking('sauce', '2', '2', { oil: '4' })],
    // 2 kg for 400: one closes the minus of 300, one stays for 200.
    items: { sauce: row('1', '200.00', '200.00'), oil: row('1', '100.00', '100.00') },
    sales: ['600.00'],
    difference: '-100.00',
  },
  {
    what: 'an item without any document takes nothing and has no price, the others are taken all the same',
    documents: [opening(line('chicken', '5', '340')), sale('10', { chicken: '0.15', sauce: '0.03' })],
    items: { chicken: row('3.5', '1190.00', '340.00') },
    sales: [null],
  },
  {
    what: 'a sale before the first document changes nothing, the opening balance stays as counted',
    documents: [sale('1', { chicken: '1' }), opening(line('chicken', '5', '340')), sale('1', { chicken: '1' })],
    items: { chicken: row('4', '1360.00', '340.00') },
    sales: [null, '340.00'],
  },
  {
    what: 'an item that only sales have named is not there',
    documents: [sale('1', { chicken: '1' })],
    items: {},
    sales: [null],
  },
  {
    what: 'counted as nothing at a price: that price counts until there is something',
    documents: [opening(line('chicken', '0', '340')), sale('2', { chicken: '0.15' })],
    items: { chicken: row('-0.3', '-102.00', '340.00') },
    sales: ['102.00'],
  },
  {
    what: 'counted as nothing, sold, received, sold again: the price of the receipt counts now',
    documents: [opening(line('oil', '0', '340')), sale('1', { oil: '1' }), receipt(line('oil', '2', '400')), sale('1', { oil: '3' })],
    items: { oil: row('-2', '-800.00', '400.00') },
    sales: ['340.00', '1200.00'],
    difference: '60.00',
  },
  {
    what: 'what a sale has taken away lets a later cooking go below zero at the last price',
    documents: [receipt(line('oil', '2', '100')), sale('1', { oil: '1.5' }), cooking('sauce', '1', '1', { oil: '2' })],
    items: { oil: row('-1.5', '-150.00', '100.00'), sauce: row('1', '200.00', '200.00') },
    sales: ['150.00'],
  },
  {
    what: 'nothing and less than nothing cost nothing and take nothing',
    documents: [receipt(line('oil', '2', '100')), sale('0', { oil: '1' }), sale('-1', { oil: '1' })],
    items: { oil: row('2', '200.00', '100.00') },
    sales: ['0.00', '0.00'],
  },
  {
    what: 'a part of a portion, and a recipe for several: 0.2 x 0.35 / 3 is cut after ten places',
    documents: [receipt(line('oil', '1', '100')), sale('0.35', { oil: '0.2' }, '3')],
    // 0.07 / 3 = 0.02333333333…
    items: { oil: row('0.9766666667', '97.67', '100.00') },
    sales: ['2.33'],
  },
  {
    what: 'exactly half a kopeck goes away from zero, also below it',
    documents: [receipt(line('oil', '1', '0.01')), sale('1', { oil: '1.5' })],
    items: { oil: row('-0.5', '-0.01', '0.01') },
    // 0.015
    sales: ['0.02'],
  },
];

test('gives the numbers counted by hand', async ({ checkout, stock }) => {
  expect(stock.system.hasExited).toBe(false); // it has installed the packages of the checkout

  const results = await calculate(checkout.directory, NAME, CASES.map(({ documents }) => ({ documents })));

  const expected = CASES.map(({ items, sales, difference = '0.00' }) => ({ items, sales: sales.map((cost) => ({ cost })), difference }));
  if (!Array.isArray(results)) throw new Error('Expected one answer for every case');
  for (const [index, { what }] of CASES.entries()) expect.soft(results[index], what).toEqual(expected[index]);
});

test('refuses what cannot be, and `warehouse-stock` still knows nothing about sales', async ({ checkout, stock }) => {
  expect(stock.system.hasExited).toBe(false);
  const lacking = [receipt(line('oil', '1', '100')), cooking('sauce', '1', '1', { oil: '2' })];
  const impossible: readonly (readonly ExactDocument[])[] = [
    lacking,
    // The sale has taken a little, but without it there would not be enough either.
    [receipt(line('oil', '1', '100')), sale('1', { oil: '0.5' }), cooking('sauce', '1', '1', { oil: '2' })],
    [opening(line('oil', '1', '100')), sale('1', { oil: '0.5' }), opening(line('oil', '1', '100'))],
    [receipt(line('oil', '1', '100')), sale('1', { oil: '0.5' }), opening(line('oil', '1', '100'))],
  ];
  expect(await calculate(checkout.directory, NAME, impossible.map((documents) => ({ documents })))).toEqual(impossible.map(() => REFUSED));

  const goods = [receipt(line('oil', '1', '100'))];
  expect(await calculate(checkout.directory, 'warehouse-stock', [{ documents: goods }, { documents: [...goods, sale('1', { oil: '1' })] }, { documents: lacking }])).toEqual([
    { items: { oil: row('1', '100.00', '100.00') } },
    REFUSED,
    REFUSED,
  ]);
});

/** A warehouse that sells more than it has every now and then. */
function randomDocuments(random: (limit: number) => number): ExactDocument[] {
  const goods = ['oil', 'garlic', 'egg'];
  const price = () => `${random(500)}.${10 + random(90)}`;
  const documents: ExactDocument[] = [];
  const counted = goods.filter(() => random(3) > 0);
  // Sometimes the till has sold before anybody has counted.
  if (random(2) === 0) documents.push(sale(randomQuantity(random, 3), { oil: randomQuantity(random, 2), egg: randomQuantity(random, 2) }));
  if (counted.length > 0) documents.push(opening(...counted.map((item) => line(item, random(4) === 0 ? '0' : randomQuantity(random, 20), price()))));
  for (let step = 0; step < 5 + random(14); step += 1) {
    const kind = random(10);
    if (kind < 3) {
      documents.push(receipt(...goods.filter(() => random(3) > 0).concat('oil').map((item) => line(item, randomQuantity(random, 6), price()))));
    } else if (kind < 5) {
      documents.push(cooking('garlic oil', randomQuantity(random, 3), randomQuantity(random, 4), { oil: randomQuantity(random, 2), garlic: randomQuantity(random, 1) }));
    } else {
      const ingredients = { oil: randomQuantity(random, 3), ...(random(2) === 0 ? { 'garlic oil': randomQuantity(random, 2) } : { egg: randomQuantity(random, 4) }) };
      documents.push(sale(randomQuantity(random, 5), ingredients, randomQuantity(random, 3)));
    }
  }
  return documents;
}

test('agrees with whole numbers on six hundred random warehouses', async ({ checkout, stock }) => {
  expect(stock.system.hasExited).toBe(false);
  const random = createRandom(80_812);
  const warehouses = Array.from({ length: 600 }, () => randomDocuments(random));
  const count = { refused: 0, belowZero: 0, unknown: 0, different: 0 };
  const expected = warehouses.map((documents) => {
    try {
      const { items, sales, difference } = exactWarehouse(documents);
      const stocked = [...items].map(([, { cost }]) => cost);
      const sold = sales.flatMap(({ taken }) => taken.map(({ cost }) => cost));
      const lines = documents.flatMap((document) => ('lines' in document ? document.lines : []));
      const brought = exactSum(lines.map(({ quantity, price }) => multiplyExact(quantity, price)));
      expect(exactSum([...stocked, ...sold, difference]), 'the counting of the scenario itself loses nothing').toBe(brought);
      count.belowZero += Number([...items.values()].some(({ quantity }) => quantity.startsWith('-')));
      count.unknown += Number(sales.some(({ cost }) => cost === null));
      count.different += Number(difference !== '0');
      const rounded = [...items].map(([item, { quantity, cost, averagePrice }]) => [item, row(quantity, inKopecks(cost), averagePrice)] as const);
      return {
        items: Object.fromEntries(rounded),
        sales: sales.map(({ cost }) => ({ cost: cost === null ? null : inKopecks(cost) })),
        difference: inKopecks(difference),
      };
    } catch (error) {
      if (!String(error).includes('not enough')) throw error;
      count.refused += 1;
      return REFUSED;
    }
  });
  for (const [what, times] of Object.entries(count)) expect(times, `warehouses that are ${what}`).toBeGreaterThan(60);

  const results = await calculate(checkout.directory, NAME, warehouses.map((documents) => ({ documents })));

  expect(results).toEqual(expected);
});

test('the counting of these scenarios agrees with numbers counted by hand', () => {
  expect(inKopecks('-52.965')).toBe('-52.97');
  expect(inKopecks('-52.9649999999')).toBe('-52.96');
  expect(inKopecks('-0.0049')).toBe('0.00');
  expect(exactSum(['1', '-0.0000000001', '-2'])).toBe('-1.0000000001');
  expect(multiplyExact('450', '-0.35')).toBe('-157.5');
  expect(exactFoodCost('619.6551724138', '4500')).toBe('13.8');
  expect(exactFoodCost('137.5', '1000'), 'exactly half goes up').toBe('13.8');
  expect(exactFoodCost('137.4999999999', '1000')).toBe('13.7');
  expect(exactFoodCost('0', '1000')).toBe('0.0');
  expect([exactFoodCost(null, '1000'), exactFoodCost('5', '0'), exactFoodCost('5', '-10')]).toEqual([null, null, null]);
});
