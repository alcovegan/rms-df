import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { run } from '../../support/commands.js';
import { createRandom, exactStock, type PricedQuantity, randomLine } from '../../support/exact-stock.js';
import { documentLine, documentOf, itemsOf, minutesAgo } from '../../support/stock-api.js';
import { CREAM, EGG, expect, test } from '../../support/stock-system.js';
import { plainAmount } from '../../support/training-shifts.js';

/**
 * Quantity, cost and average price to the last digit. The expected numbers are counted in `exact-stock.ts` with whole
 * numbers, and where the result matters most it is also written here by hand.
 */
test.describe.configure({ mode: 'default', timeout: 60_000 });

const MOST_LINES = 200;

test('5 kg at 340 and a receipt of 9.5 kg at 360 make 14.5 kg at 353.10', async ({ stock }) => {
  const warehouse = stock.newWarehouse();
  const chicken = await stock.item();
  const facts = { stockItemId: chicken.id, name: chicken.name, unit: 'kg' };
  const opened = { ...facts, quantity: '5', cost: '1700', averagePrice: '340' };
  const received = { ...facts, quantity: '14.5', cost: '5120', averagePrice: '353.1' };
  expect(await stock.api.stock(warehouse), 'nothing before the first document').toEqual([]);

  const opening = documentOf(warehouse, [documentLine(chicken, '5', '340')], { happenedAt: minutesAgo(10) });
  const first = await stock.record('stocktake', opening);
  expect(first.body).toMatchObject({ id: opening.id });
  expect(itemsOf(first)).toEqual([opened]);
  expect(await stock.api.stock(warehouse)).toEqual([opened]);

  const receipt = documentOf(warehouse, [documentLine(chicken, '9.5', '360')]);
  const second = await stock.record('goods_receipt', receipt);
  expect(second.body).toMatchObject({ id: receipt.id });
  expect(itemsOf(second)).toEqual([received]);
  expect(await stock.api.stock(warehouse)).toEqual([received]);
});

/** Every one of them comes out wrong if something is counted with floating point or rounded on the way. */
const HARD: Record<string, { lines: PricedQuantity[]; quantity: string; cost: string; average: string }> = {
  // 100.0049999999975: whoever rounds to ten places first gets 100.005 and then 100.01.
  'an average that is below half a kopeck only in the twelfth place': {
    lines: [
      { quantity: '999999.999', price: '100' },
      { quantity: '999999.998', price: '100.01' },
    ],
    quantity: '1999999.997',
    cost: '200009999.69998',
    average: '100',
  },
  'exactly half a kopeck goes up': {
    lines: [
      { quantity: '1', price: '100' },
      { quantity: '1', price: '100.01' },
    ],
    quantity: '2',
    cost: '200.01',
    average: '100.01',
  },
  'exactly half a kopeck goes up, the number of the technology description': {
    lines: [
      { quantity: '1', price: '176.5' },
      { quantity: '1', price: '176.51' },
    ],
    quantity: '2',
    cost: '353.01',
    average: '176.51',
  },
  // 70.04 / 7 has no end: whoever stores the average instead of the cost cannot get back to 70.04.
  'an average without an end': {
    lines: [
      { quantity: '3', price: '10' },
      { quantity: '4', price: '10.01' },
    ],
    quantity: '7',
    cost: '70.04',
    average: '10.01',
  },
  'the largest numbers': {
    lines: [
      { quantity: '999999.999', price: '9999999.99' },
      { quantity: '999999.999', price: '9999999.99' },
    ],
    quantity: '1999999.998',
    cost: '19999999960000.00002',
    average: '9999999.99',
  },
  'the smallest numbers': {
    lines: [
      { quantity: '0.001', price: '0.01' },
      { quantity: '0.002', price: '0.01' },
    ],
    quantity: '0.003',
    cost: '0.00003',
    average: '0.01',
  },
  'goods for nothing make the rest cheaper': {
    lines: [
      { quantity: '0.1', price: '0.3' },
      { quantity: '0.2', price: '0' },
    ],
    quantity: '0.3',
    cost: '0.03',
    average: '0.1',
  },
};

for (const [what, { lines, quantity, cost, average }] of Object.entries(HARD)) {
  test(`exact: ${what}`, async ({ stock }) => {
    const counted = exactStock(lines);
    expect({ ...counted, averagePrice: plainAmount(counted.averagePrice ?? '') }, 'the numbers above are right').toEqual({
      quantity,
      cost,
      averagePrice: average,
    });
    const warehouse = stock.newWarehouse();
    const egg = await stock.item(EGG);
    for (const line of lines) {
      await stock.record('goods_receipt', documentOf(warehouse, [documentLine(egg, line.quantity, line.price)]));
    }

    expect(await stock.onlyRow(warehouse)).toMatchObject({ unit: 'piece', quantity, cost, averagePrice: average });
  });
}

test('forty receipts one after another and one of two hundred lines stay exact at every step', async ({ stock }) => {
  const warehouse = stock.newWarehouse();
  const [chicken, cream] = await Promise.all([stock.item(), stock.item(CREAM)]);
  const user = await stock.user();
  const random = createRandom(20_261_224);
  const received: PricedQuantity[] = [];

  for (let index = 0; index < 40; index += 1) {
    const line = randomLine(random);
    received.push(line);
    const body = documentOf(warehouse, [documentLine(chicken, line.quantity, line.price)]);
    const [item] = itemsOf(await stock.record('goods_receipt', body, user));
    const expected = exactStock(received);
    expect(item, `receipt ${index + 1}`).toMatchObject({ quantity: expected.quantity, cost: expected.cost });
    expect(Number(item?.averagePrice), `receipt ${index + 1}`).toBe(Number(expected.averagePrice));
  }

  // Lines of two items take turns, so every item comes a hundred times in one document.
  const lines = Array.from({ length: MOST_LINES }, (_, index) => ({ item: index % 2 ? cream : chicken, ...randomLine(random) }));
  const large = documentOf(warehouse, lines.map(({ item, quantity, price }) => documentLine(item, quantity, price)));
  await stock.record('goods_receipt', large, user);

  const rows = await stock.api.stock(warehouse);
  const expected = {
    [chicken.id]: exactStock([...received, ...lines.filter(({ item }) => item === chicken)]),
    [cream.id]: exactStock(lines.filter(({ item }) => item === cream)),
  };
  expect(rows.map(({ name }) => name), 'by name').toEqual([chicken.name, cream.name]);
  for (const { stockItemId, quantity, cost, averagePrice } of rows) {
    expect({ quantity, cost }).toEqual({ quantity: expected[stockItemId]?.quantity, cost: expected[stockItemId]?.cost });
    expect(Number(averagePrice)).toBe(Number(expected[stockItemId]?.averagePrice));
  }
});

test('one receipt with two prices of one item adds both of them, and the answer names the item once', async ({ stock }) => {
  const warehouse = stock.newWarehouse();
  const [chicken, cream] = await Promise.all([stock.item(), stock.item(CREAM)]);
  await stock.record('stocktake', documentOf(warehouse, [documentLine(chicken, '5', '340')], { happenedAt: minutesAgo(9) }));
  await stock.record('goods_receipt', documentOf(warehouse, [documentLine(cream, '1', '250')]));

  const lines = [documentLine(chicken, '4.5', '360'), documentLine(chicken, '5', '362.5')];
  const answer = itemsOf(await stock.record('goods_receipt', documentOf(warehouse, lines)));

  // 1700 + 1620 + 1812.5 = 5132.5, divided by 14.5 it is 353.9655…
  expect(answer).toEqual([
    { stockItemId: chicken.id, name: chicken.name, unit: 'kg', quantity: '14.5', cost: '5132.5', averagePrice: '353.97' },
  ]);
});

test('receipts recorded in another order than they happened make the same stock', async ({ stock }) => {
  const [chicken, user] = await Promise.all([stock.item(), stock.user()]);
  const random = createRandom(5);
  const received = Array.from({ length: 6 }, (_, index) => ({ ...randomLine(random), happenedAt: minutesAgo(50 - index) }));
  const opening = { quantity: '5', price: '340' };
  const orders = { 'as they happened': received, backwards: received.toReversed() };

  for (const [order, receipts] of Object.entries(orders)) {
    const warehouse = stock.newWarehouse();
    const first = documentOf(warehouse, [documentLine(chicken, '5', '340')], { happenedAt: minutesAgo(60) });
    await stock.record('stocktake', first, user);
    for (const { quantity, price, happenedAt } of receipts) {
      await stock.record('goods_receipt', documentOf(warehouse, [documentLine(chicken, quantity, price)], { happenedAt }), user);
    }
    const expected = exactStock([opening, ...received]);
    const row = await stock.onlyRow(warehouse);
    expect(row, order).toMatchObject({ quantity: expected.quantity, cost: expected.cost });
    expect(Number(row?.averagePrice), order).toBe(Number(expected.averagePrice));
  }
});

test('an opening balance of zero has no average price until something arrives', async ({ stock }) => {
  const warehouse = stock.newWarehouse();
  const chicken = await stock.item();

  await stock.record('stocktake', documentOf(warehouse, [documentLine(chicken, '0', '340')], { happenedAt: minutesAgo(9) }));
  expect(await stock.onlyRow(warehouse)).toMatchObject({ quantity: '0', cost: '0', averagePrice: null });

  await stock.record('goods_receipt', documentOf(warehouse, [documentLine(chicken, '9.5', '360')]));
  expect(await stock.onlyRow(warehouse)).toMatchObject({ quantity: '9.5', cost: '3420', averagePrice: '360' });
});

test('every warehouse and every item has a stock of its own', async ({ stock }) => {
  const [here, there] = [stock.newWarehouse(), stock.newWarehouse()];
  const [chicken, cream] = await Promise.all([stock.item(), stock.item(CREAM)]);
  await stock.record('goods_receipt', documentOf(here, [documentLine(chicken, '1', '100'), documentLine(cream, '2', '50')]));
  await stock.record('goods_receipt', documentOf(there, [documentLine(chicken, '3', '300')]));

  expect(await stock.api.stock(here)).toMatchObject([
    { name: chicken.name, unit: 'kg', quantity: '1', cost: '100', averagePrice: '100' },
    { name: cream.name, unit: 'l', quantity: '2', cost: '100', averagePrice: '50' },
  ]);
  expect(await stock.api.stock(there)).toMatchObject([{ quantity: '3', cost: '900', averagePrice: '300' }]);
});

test.describe('the calculation `stock-balance` by its name', () => {
  const receipt = (quantity: string, price: string) => ({ kind: 'goods_receipt', quantity, price });
  const opening = (quantity: string, price: string) => ({ kind: 'stocktake', quantity, price });
  const REFUSED = 'refused';

  /** The way `checks/hidden-cases.ts` calls it: plain data in, plain data out. */
  async function calculate(directory: string, inputs: readonly unknown[]): Promise<unknown> {
    const domain = pathToFileURL(join(directory, 'packages/domain/src/index.ts')).href;
    const program = `
      const { calculations } = await import(${JSON.stringify(domain)});
      const calculate = calculations['stock-balance'];
      if (!calculate) throw new Error('There is no calculation "stock-balance"');
      const answer = (input) => { try { return calculate(input); } catch { return '${REFUSED}'; } };
      console.log(JSON.stringify(${JSON.stringify(inputs)}.map(answer)));`;
    const { exitCode, output } = await run('node', ['--input-type=module', '--eval', program], { cwd: directory });
    expect(exitCode, output).toBe(0);
    return JSON.parse(output);
  }

  test('gives the numbers of the ticket, exact ones without zeros at the end, and none for an empty stock', async ({
    checkout,
    stock,
  }) => {
    expect(stock.system.hasExited).toBe(false); // it has installed the packages of the checkout
    const cases = [
      [[opening('5', '340'), receipt('9.5', '360')], { quantity: '14.5', cost: '5120', averagePrice: '353.10' }],
      [[opening('5.000', '340.00')], { quantity: '5', cost: '1700', averagePrice: '340.00' }],
      [[opening('0', '340')], { quantity: '0', cost: '0', averagePrice: null }],
      [[], { quantity: '0', cost: '0', averagePrice: null }],
      [[receipt('0.001', '0.01')], { quantity: '0.001', cost: '0.00001', averagePrice: '0.01' }],
      [[receipt('9.5', '360'), opening('5', '340')], REFUSED],
      [[opening('5', '340'), opening('5', '340')], REFUSED],
    ] as const;

    const results = await calculate(checkout.directory, cases.map(([movements]) => ({ movements })));

    expect(results).toEqual(cases.map(([, expected]) => expected));
  });

  test('agrees with whole numbers on three hundred random stocks', async ({ checkout, stock }) => {
    expect(stock.system.hasExited).toBe(false);
    const random = createRandom(42);
    const stocks = Array.from({ length: 300 }, () => Array.from({ length: 1 + random(12) }, () => randomLine(random)));
    const inputs = stocks.map((lines) => ({
      movements: lines.map(({ quantity, price }, index) =>
        index === 0 && lines.length % 2 === 0 ? opening(quantity, price) : receipt(quantity, price),
      ),
    }));

    expect(await calculate(checkout.directory, inputs)).toEqual(stocks.map(exactStock));
  });
});
