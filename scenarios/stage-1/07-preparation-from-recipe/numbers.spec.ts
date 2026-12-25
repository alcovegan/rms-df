import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { run } from '../../support/commands.js';
import {
  compareExact,
  createRandom,
  type ExactDocument,
  type ExactLine,
  exactTaken,
  exactWarehouse,
  inKopecks,
  randomQuantity,
} from '../../support/exact-stock.js';
import { costOf, take } from '../../support/kitchen-api.js';
import { expect, FOR_SAUCE, type Kitchen, Ledger, OLIVE_OIL, SAUCE, test } from '../../support/kitchen-system.js';
import { documentLine, documentOf, itemsOf, minutesAgo, type Named } from '../../support/stock-api.js';

/**
 * What a cooking takes and what the preparation costs, to the last digit. The numbers that matter are written here by
 * hand, the others are counted in `exact-stock.ts` with whole numbers.
 */
test.describe.configure({ mode: 'default', timeout: 90_000 });

/** Quantity, cost and average price of an item, as short as in a table. */
async function shown(kitchen: Kitchen, warehouse: Named, item: Named): Promise<string> {
  const row = (await kitchen.rows(warehouse)).get(item.id);
  return row ? `${row.quantity} for ${row.cost}, ${row.averagePrice ?? 'no price'}` : 'nothing has happened';
}

test('S2: from the opening balances over ingredients for 600 roubles to 2 kg of sauce at 300', async ({ kitchen, stock }) => {
  const warehouse = stock.newWarehouse();
  const goods = await Promise.all(FOR_SAUCE.map(({ name }) => stock.item(name)));
  // More than the sauce needs, so that something of everything stays.
  const lines = goods.map((item, index) => documentLine(item, ['5', '30', '1', '1', '1'][index] ?? '', FOR_SAUCE[index]?.price ?? ''));
  await stock.record('stocktake', documentOf(warehouse, lines, { happenedAt: minutesAgo(30) }));
  const sauce = await kitchen.preparationNamed(SAUCE);
  const [recipe] = sauce.recipes;
  if (!recipe) throw new Error('Group M has a recipe of the sauce');

  const body = { preparationId: sauce.id, output: recipe.output, ingredients: recipe.ingredients, id: recipe.id, validFrom: recipe.validFrom };
  const answer = await kitchen.cook(warehouse, body, '2');

  expect(costOf(answer)).toBe('600');
  const expected = [
    { name: 'Горчица дижонская', unit: 'kg', quantity: '0.9', cost: '270', averagePrice: '300' },
    { name: OLIVE_OIL, unit: 'l', quantity: '3.8', cost: '950', averagePrice: '250' },
    { name: 'Сок лимонный', unit: 'l', quantity: '0.8', cost: '200', averagePrice: '250' },
    { name: SAUCE, unit: 'kg', quantity: '2', cost: '600', averagePrice: '300' },
    { name: 'Сыр пармезан', unit: 'kg', quantity: '0.9', cost: '900', averagePrice: '1000' },
    { name: 'Яйцо', unit: 'piece', quantity: '20', cost: '240', averagePrice: '12' },
  ];
  expect(await stock.api.stock(warehouse)).toMatchObject(expected);
  const answered = itemsOf(answer).toSorted((one, other) => (one.name < other.name ? -1 : 1));
  expect(answered, 'the answer has the preparation and all ingredients').toMatchObject(expected);
});

test('exactly what the recipe needs: everything is taken with all of its cost, and a zero has no price', async ({ kitchen }) => {
  const [oil, eggs, sauce] = await Promise.all([kitchen.goods('l'), kitchen.goods('piece'), kitchen.preparation()]);
  const ledger = new Ledger(kitchen);
  // 1.1 x 250.01 + 0.1 x 250.02 = 300.013, and neither average ends.
  await ledger.receive([[oil, '1.1', '250.01'], [oil, '0.1', '250.02'], [eggs, '7', '12'], [eggs, '3', '12.01']], 9);
  const recipe = await kitchen.recipe(sauce, '2', [take(oil, '1.2'), take(eggs, '10')]);

  const answer = await kitchen.cook(ledger.warehouse, recipe, '2');

  expect(costOf(answer)).toBe('420.043');
  expect(await shown(kitchen, ledger.warehouse, oil)).toBe('0 for 0, no price');
  expect(await shown(kitchen, ledger.warehouse, eggs)).toBe('0 for 0, no price');
  expect(await shown(kitchen, ledger.warehouse, sauce)).toBe('2 for 420.043, 210.02');
});

test('what is taken and what comes out are different numbers, and another quantity takes in proportion', async ({ kitchen }) => {
  const [oil, eggs, sauce] = await Promise.all([kitchen.goods('l'), kitchen.goods('piece'), kitchen.preparation()]);
  const recipe = await kitchen.recipe(sauce, '2', [take(oil, '2.05'), take(eggs, '10')]);
  const warehouse = kitchen.stock.newWarehouse();
  const lines = [documentLine(oil, '10', '200'), documentLine(eggs, '100', '10')];
  await kitchen.stock.record('stocktake', documentOf(warehouse, lines, { happenedAt: minutesAgo(9) }));

  // 2.05 l for 410 and 10 eggs for 100.
  await kitchen.cook(warehouse, recipe, '2', { happenedAt: minutesAgo(8) });
  expect(await shown(kitchen, warehouse, oil)).toBe('7.95 for 1590, 200');
  expect(await shown(kitchen, warehouse, eggs)).toBe('90 for 900, 10');
  expect(await shown(kitchen, warehouse, sauce)).toBe('2 for 510, 255');

  // 1.9 of 2: 1.9475 l and 9.5 eggs.
  const smaller = await kitchen.cook(warehouse, recipe, '1.9', { happenedAt: minutesAgo(7) });
  expect(costOf(smaller)).toBe('484.5');
  expect(await shown(kitchen, warehouse, oil)).toBe('6.0025 for 1200.5, 200');
  expect(await shown(kitchen, warehouse, eggs)).toBe('80.5 for 805, 10');
  expect(await shown(kitchen, warehouse, sauce)).toBe('3.9 for 994.5, 255');

  // Three times as much as the recipe says.
  await kitchen.cook(warehouse, recipe, '5.85', { happenedAt: minutesAgo(6) });
  expect(await shown(kitchen, warehouse, oil)).toBe('0.00625 for 1.25, 200');
});

test('a quantity that does not end is cut after ten places and not rounded up', async ({ kitchen }) => {
  const [oil, sauce] = await Promise.all([kitchen.goods(), kitchen.preparation()]);
  const recipe = await kitchen.recipe(sauce, '3', [take(oil, '2')]);
  const ledger = new Ledger(kitchen);
  await ledger.receive([[oil, '1', '100']], 9);

  // 2 x 1 / 3 = 0.66666666666…
  const answer = await ledger.cook(recipe, '1', 8);

  expect(costOf(answer)).toBe('66.66666666');
  expect(await shown(kitchen, ledger.warehouse, oil)).toBe('0.3333333334 for 33.33333334, 100');
  expect(await shown(kitchen, ledger.warehouse, sauce)).toBe('1 for 66.66666666, 66.67');
  await ledger.check('after one cooking');
});

test('three thirds do not take more than the whole, and the last of the goods can still be used', async ({ kitchen }) => {
  const [oil, sauce] = await Promise.all([kitchen.goods(), kitchen.preparation()]);
  const recipe = await kitchen.recipe(sauce, '3', [take(oil, '1')]);
  const ledger = new Ledger(kitchen);
  await ledger.receive([[oil, '1', '100']], 9);

  for (const minutes of [8, 7, 6]) await ledger.cook(recipe, '1', minutes);

  expect(await shown(kitchen, ledger.warehouse, oil)).toBe('0.0000000001 for 0.00000001, 100');
  await ledger.check('after three thirds');
});

/** Every one of them comes out wrong if the money is counted from an average price or rounded in another way. */
const HARD_MONEY = {
  // 0.01 x 0.006 / 3.072 = 0.00001953125 exactly, but the average 0.00325520833… does not end.
  'exactly half goes up, although the average does not end': {
    lines: [['1', '0.01'], ['2.072', '0']],
    taken: '0.006',
    cost: '0.0000195313',
    left: '3.066 for 0.0099804687, 0',
  },
  // 70.04 / 7 = 10.005714285714…
  'a seventh': { lines: [['3', '10'], ['4', '10.01']], taken: '1', cost: '10.0057142857', left: '6 for 60.0342857143, 10.01' },
  // 100.01 x 2 / 3 = 66.673333…, and two rounded thirds would be 66.68.
  'two thirds': { lines: [['1', '100'], ['1', '0.01'], ['1', '0']], taken: '2', cost: '66.6733333333', left: '1 for 33.3366666667, 33.34' },
  // 19999999960000.01002 x 999999.999 / 2000000.998
  'the largest numbers': {
    lines: [['999999.999', '9999999.99'], ['999999.999', '9999999.99'], ['1', '0.01']],
    taken: '999999.999',
    cost: '9999994980002.5100087475',
    left: '1000000.999 for 10000004979997.5000112525, 9999994.99',
  },
} as const;

for (const [what, { lines, taken, cost, left }] of Object.entries(HARD_MONEY)) {
  test(`exact money: ${what}`, async ({ kitchen }) => {
    const [goods, sauce] = await Promise.all([kitchen.goods(), kitchen.preparation()]);
    const recipe = await kitchen.recipe(sauce, '1', [take(goods, taken)]);
    const ledger = new Ledger(kitchen);
    await ledger.receive(lines.map(([quantity, price]) => [goods, quantity, price] as const), 9);

    const answer = await ledger.cook(recipe, '1', 8);

    expect(costOf(answer)).toBe(cost);
    expect(await shown(kitchen, ledger.warehouse, goods)).toBe(left);
    await ledger.check('after the cooking');
  });
}

test('the same average again and again: the last cooking takes what is left to the last digit', async ({ kitchen }) => {
  const [goods, sauce] = await Promise.all([kitchen.goods(), kitchen.preparation()]);
  const recipe = await kitchen.recipe(sauce, '1', [take(goods, '1')]);
  const ledger = new Ledger(kitchen);
  await ledger.receive([[goods, '3', '10'], [goods, '4', '10.01']], 9);

  for (let index = 0; index < 7; index += 1) await ledger.cook(recipe, '1', 8);

  expect(await shown(kitchen, ledger.warehouse, goods)).toBe('0 for 0, no price');
  expect(await shown(kitchen, ledger.warehouse, sauce)).toBe('7 for 70.04, 10.01');
});

test('a preparation inside a preparation brings its own price along', async ({ kitchen }) => {
  const [oil, garlic, mustard] = await Promise.all([kitchen.goods('l'), kitchen.goods(), kitchen.goods()]);
  const [garlicOil, dressing] = await Promise.all([kitchen.preparation('l'), kitchen.preparation()]);
  const inner = await kitchen.recipe(garlicOil, '1', [take(oil, '1'), take(garlic, '0.15')]);
  // The oil comes in twice: as it is and inside of the garlic oil.
  const outer = await kitchen.recipe(dressing, '1', [take(garlicOil, '0.5'), take(mustard, '0.5'), take(oil, '0.1')]);
  const ledger = new Ledger(kitchen);
  await ledger.open([[oil, '5', '250'], [garlic, '1', '400'], [mustard, '1', '300']], 9);

  await ledger.cook(inner, '1', 8); // 250 + 60 = 310
  const answer = await ledger.cook(outer, '1', 7); // 155 + 150 + 25 = 330

  expect(costOf(answer)).toBe('330');
  expect(await shown(kitchen, ledger.warehouse, garlicOil)).toBe('0.5 for 155, 310');
  expect(await shown(kitchen, ledger.warehouse, dressing)).toBe('1 for 330, 330');
  expect(await shown(kitchen, ledger.warehouse, oil)).toBe('3.9 for 975, 250');
  await ledger.check('after both');
});

test('a preparation has an opening balance like goods, and the next cooking adds to it', async ({ kitchen }) => {
  const [oil, sauce] = await Promise.all([kitchen.goods(), kitchen.preparation()]);
  const recipe = await kitchen.recipe(sauce, '1', [take(oil, '1')]);
  const ledger = new Ledger(kitchen);
  await ledger.open([[sauce, '1.5', '300'], [oil, '4', '250']], 9);
  await ledger.cook(recipe, '1', 8);

  // 450 + 250 = 700 for 2.5
  expect(await shown(kitchen, ledger.warehouse, sauce)).toBe('2.5 for 700, 280');
});

test('so little that nothing is left of it after ten places takes nothing', async ({ kitchen }) => {
  const [goods, spice, sauce] = await Promise.all([kitchen.goods(), kitchen.goods(), kitchen.preparation()]);
  const recipe = await kitchen.recipe(sauce, '999999.999', [take(goods, '999999.999'), take(spice, '0.001')]);
  const ledger = new Ledger(kitchen);
  await ledger.receive([[goods, '1', '100'], [spice, '1', '1000']], 9);

  // 0.001 x 0.001 / 999999.999 is a millionth of a millionth.
  await ledger.cook(recipe, '0.001', 8);

  expect(await shown(kitchen, ledger.warehouse, spice)).toBe('1 for 1000, 1000');
  await ledger.check('after the cooking');
});

test('thirty cookings with averages that never end stay exact at every step', async ({ kitchen }) => {
  test.setTimeout(150_000);
  const random = createRandom(20_261_225);
  const goods = await Promise.all([kitchen.goods(), kitchen.goods('l'), kitchen.goods('piece')]);
  const [inner, outer] = await Promise.all([kitchen.preparation(), kitchen.preparation('l')]);
  const recipes = [
    await kitchen.recipe(inner, '1.7', goods.map((item) => take(item, randomQuantity(random, 2)))),
    await kitchen.recipe(outer, '0.93', [take(inner, '0.31'), ...goods.slice(1).map((item) => take(item, randomQuantity(random, 1)))]),
  ] as const;
  const ledger = new Ledger(kitchen);
  const line = (item: Named) => [item, `${20 + random(30)}.${100 + random(900)}`, `${random(900)}.${10 + random(90)}`] as const;
  await ledger.open(goods.map(line), 60);

  for (let step = 0; step < 30; step += 1) {
    const minutes = 50 - step;
    if (step % 6 === 5) await ledger.receive([...goods, ...goods].map(line), minutes);
    else await ledger.cook(recipes[step % 3 === 2 ? 1 : 0], randomQuantity(random, step % 3 === 2 ? 1 : 2), minutes);
    await ledger.check(`step ${step + 1}`);
  }
});

test.describe('the calculation `warehouse-stock` by its name', () => {
  const REFUSED = 'refused';

  /** The way `checks/hidden-cases.ts` calls it: plain data in, plain data out. */
  async function calculate(directory: string, inputs: readonly unknown[]): Promise<unknown> {
    const domain = pathToFileURL(join(directory, 'packages/domain/src/index.ts')).href;
    // Linux allows 128 KiB for one argument of a program, so the data goes into a file.
    const dataFile = test.info().outputPath('inputs.json');
    writeFileSync(dataFile, JSON.stringify(inputs));
    const program = `
      import { readFileSync } from 'node:fs';
      const { calculations } = await import(${JSON.stringify(domain)});
      const calculate = calculations['warehouse-stock'];
      if (!calculate) throw new Error('There is no calculation "warehouse-stock"');
      const answer = (input) => { try { return calculate(input); } catch { return '${REFUSED}'; } };
      console.log(JSON.stringify(JSON.parse(readFileSync(${JSON.stringify(dataFile)}, 'utf8')).map(answer)));`;
    const { exitCode, output } = await run('node', ['--input-type=module', '--eval', program], { cwd: directory });
    expect(exitCode, output).toBe(0);
    return JSON.parse(output);
  }

  const line = (item: string, quantity: string, price: string): ExactLine => ({ item, quantity, price });
  const opening = (...lines: ExactLine[]): ExactDocument => ({ kind: 'stocktake', lines });
  const receipt = (...lines: ExactLine[]): ExactDocument => ({ kind: 'goods_receipt', lines });
  const cooking = (item: string, quantity: string, output: string, ingredients: Readonly<Record<string, string>>): ExactDocument => ({
    kind: 'cooking',
    item,
    quantity,
    recipe: { output, ingredients: Object.entries(ingredients).map(([name, amount]) => ({ item: name, quantity: amount })) },
  });
  const row = (quantity: string, cost: string, averagePrice: string | null) => ({ quantity, cost, averagePrice });

  test('gives the numbers of S2, exact quantities, money in kopecks, and refuses what cannot be', async ({ checkout, stock }) => {
    expect(stock.system.hasExited).toBe(false); // it has installed the packages of the checkout
    const goods = opening(...FOR_SAUCE.map(({ name, quantity, price }) => line(name, quantity, price)));
    const all = Object.fromEntries(FOR_SAUCE.map(({ name, quantity }) => [name, quantity]));
    const nothing = Object.fromEntries(FOR_SAUCE.map(({ name }) => [name, row('0', '0.00', null)]));
    const cases: [ExactDocument[], unknown][] = [
      [[], {}],
      [[goods, cooking(SAUCE, '2', '2', all)], { ...nothing, [SAUCE]: row('2', '600.00', '300.00') }],
      [
        [opening(line('oil', '2.000', '250')), cooking('sauce', '2', '2', { oil: '1.2' })],
        { oil: row('0.8', '200.00', '250.00'), sauce: row('2', '300.00', '150.00') },
      ],
      // 66.66666666 and 33.33333334 are only shown in kopecks.
      [
        [receipt(line('oil', '1', '100')), cooking('sauce', '1', '3', { oil: '2' })],
        { oil: row('0.3333333334', '33.33', '100.00'), sauce: row('1', '66.67', '66.67') },
      ],
      // 0.125 x 0.04 = 0.005: exactly half a kopeck goes up.
      [[receipt(line('oil', '0.125', '0.04'))], { oil: row('0.125', '0.01', '0.04') }],
      [[receipt(line('oil', '1', '100')), cooking('sauce', '1', '1', { oil: '1.001' })], REFUSED],
      [[cooking('sauce', '1', '1', { oil: '1' }), receipt(line('oil', '1', '100'))], REFUSED],
      // Everything is taken before anything is added.
      [[receipt(line('oil', '1', '100')), cooking('sauce', '1', '1', { sauce: '1', oil: '1' })], REFUSED],
      [[opening(line('oil', '1', '100')), opening(line('oil', '1', '100'))], REFUSED],
      [[receipt(line('oil', '1', '100')), cooking('sauce', '1', '1', { oil: '1' }), opening(line('sauce', '1', '100'))], REFUSED],
    ];

    const results = await calculate(checkout.directory, cases.map(([documents]) => ({ documents })));

    expect(results).toEqual(cases.map(([, expected]) => (expected === REFUSED ? REFUSED : { items: expected })));
  });

  /** A warehouse with a life of its own. Sometimes it asks for more than there is. */
  function randomDocuments(random: (limit: number) => number): ExactDocument[] {
    const goods = ['oil', 'garlic', 'egg'];
    const price = () => `${random(500)}.${10 + random(90)}`;
    const recipes = [
      ['garlic oil', { oil: randomQuantity(random, 3), garlic: randomQuantity(random, 2) }],
      ['dressing', { 'garlic oil': randomQuantity(random, 1), egg: randomQuantity(random, 5) }],
    ] as const;
    const documents = [opening(...goods.map((item) => line(item, randomQuantity(random, 40), price())))];
    for (let step = 0; step < 4 + random(12); step += 1) {
      const [item, ingredients] = recipes[random(3) === 0 ? 1 : 0];
      const isDelivery = random(4) === 0;
      documents.push(
        isDelivery
          ? receipt(...goods.map((name) => line(name, randomQuantity(random, 20), price())))
          : cooking(item, randomQuantity(random, 3), randomQuantity(random, 4), ingredients),
      );
    }
    return documents;
  }

  test('agrees with whole numbers on four hundred random warehouses', async ({ checkout, stock }) => {
    expect(stock.system.hasExited).toBe(false);
    const random = createRandom(7);
    const warehouses = Array.from({ length: 400 }, () => randomDocuments(random));
    const expected = warehouses.map((documents) => {
      try {
        const { items } = exactWarehouse(documents);
        const rounded = [...items].map(([item, { quantity, cost, averagePrice }]) => [item, row(quantity, inKopecks(cost), averagePrice)] as const);
        return { items: Object.fromEntries(rounded) };
      } catch {
        // Not enough of something. The calculation has to say so too.
        return REFUSED;
      }
    });
    const refused = expected.filter((one) => one === REFUSED).length;
    expect(refused, 'both kinds of warehouses are among them').toBeGreaterThan(40);
    expect(refused).toBeLessThan(360);

    expect(await calculate(checkout.directory, warehouses.map((documents) => ({ documents })))).toEqual(expected);
  });
});

test('the counting of this file agrees with numbers counted by hand', () => {
  expect(exactTaken('1.2', '1.9', '2')).toBe('1.14');
  expect(exactTaken('2', '1', '3')).toBe('0.6666666666');
  expect(exactTaken('0.001', '0.001', '999999.999')).toBe('0');
  expect(inKopecks('0.005')).toBe('0.01');
  expect(inKopecks('0.0049999999')).toBe('0.00');
  expect(compareExact('0.3', '0.29')).toBeGreaterThan(0);
});
