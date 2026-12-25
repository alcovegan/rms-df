import { FOR_SAUCE, SAUCE } from '../../support/kitchen-system.js';
import { CAESAR, expect, PASTA, Shop, test, type Trade, type TradeDish } from '../../support/sales-system.js';
import { CHICKEN } from '../../support/stock-system.js';
import { momentOf } from '../../support/training-shifts.js';

/** The way of the Caesar through RMS, and what the same shift does when the till sends it once more or in another form. */
test.describe.configure({ mode: 'default', timeout: 90_000 });

const RECEIVED_LATER = 90;

/** S1 and S2 in a warehouse of its own: 14.5 kg of chicken for 5120 and 2 kg of sauce for 600. */
async function cookLikeS2(trade: Trade, shop: Shop): Promise<TradeDish> {
  const { stock, kitchen } = trade;
  const [chicken, sauce] = await Promise.all([stock.item(CHICKEN), stock.item(SAUCE)]);
  const goods = await Promise.all(FOR_SAUCE.map(async ({ name, quantity, price }) => [await stock.item(name), quantity, price] as const));
  const { recipes } = await kitchen.preparationNamed(SAUCE);
  const { dishes } = await trade.api.dishes();
  const caesar = dishes.find(({ name }) => name === CAESAR.name);
  if (!recipes[0] || !caesar?.recipes[0] || caesar.price === null) throw new Error('Group M knows how to make the sauce and the Caesar');
  const kinds = [chicken, ...goods.map(([item]) => item)].map((item) => ({ ...item, kind: 'goods' }));
  const dish: TradeDish = { id: caesar.id, ...CAESAR, price: caesar.price };
  shop.knows([dish], [...kinds, { ...sauce, kind: 'preparation' }], [{ ...caesar.recipes[0], dishId: caesar.id }]);
  await shop.open([[chicken, '5', '340'], ...goods], 200);
  await shop.receive([[chicken, '9.5', '360']], RECEIVED_LATER + 60);
  await shop.cook({ ...recipes[0], preparationId: sauce.id }, '2', RECEIVED_LATER);
  return dish;
}

test('S3: after S1 and S2 the till sells ten portions: revenue, cost, food cost and what is left, to the last digit', async ({ shop, stock, trade }) => {
  const caesar = await cookLikeS2(trade, shop);
  const [chicken, sauce] = await Promise.all([stock.item(CHICKEN), stock.item(SAUCE)]);

  const sold = await shop.sell(shop.shift([shop.receipt(30, shop.line(caesar, '10'))]));

  expect(sold.total).toBe('4500');
  expect(sold.costing).toEqual({ state: 'calculated', cost: '619.6551724138', foodCost: '13.8', revenueWithoutCost: '0' });
  expect(sold.pointOfSale).toEqual({ name: shop.point.name, warehouseName: shop.warehouse.name });
  expect(sold.dishes).toEqual([
    {
      dishCode: CAESAR.code,
      dishName: CAESAR.name,
      dish: { id: caesar.id, name: CAESAR.name },
      quantity: '10',
      sum: '4500',
      cost: '619.6551724138',
      foodCost: '13.8',
      problem: null,
    },
  ]);
  expect(sold.taken).toEqual([
    { stockItemId: chicken.id, name: CHICKEN, unit: 'kg', kind: 'goods', quantity: '1.5', cost: '529.6551724138' },
    { stockItemId: sauce.id, name: SAUCE, unit: 'kg', kind: 'preparation', quantity: '0.3', cost: '90' },
  ]);
  const rows = await trade.kitchen.rows(shop.warehouse);
  expect(rows.get(chicken.id)).toMatchObject({ quantity: '13', cost: '4590.3448275862', averagePrice: '353.1' });
  expect(rows.get(sauce.id)).toMatchObject({ quantity: '1.7', cost: '510', averagePrice: '300' });
  // The list says the same as the shift itself.
  expect((await trade.api.shiftWithNumber(sold.number))?.costing).toEqual(sold.costing);
  await shop.check('S3 in whole numbers');
});

test('S26, the first half: a sale out of nothing takes the last average price, and the next receipt closes the minus', async ({ shop, trade }) => {
  const chicken = await shop.goods();
  const caesar = await shop.dish([{ stockItemId: chicken.id, quantity: '0.15' }]);
  await shop.open([[chicken, '5', '340']], 200);
  await shop.receive([[chicken, '9.5', '360']], 180);
  const everything = shop.receipt(120, shop.line(caesar, '96'));
  const last = shop.receipt(110, shop.line(caesar, '0.66666'));
  // 96 portions take 14.4 kg, 0.66666 of a portion almost all of the rest, and one ten thousandth of a gram stays.
  await shop.sell(shop.shift([everything, last]));
  await shop.check('almost everything is sold');

  const sold = await shop.sell(shop.shift([shop.receipt(60, shop.line(caesar, '1'))]));
  expect(await shop.readStock()).toMatchObject({ [chicken.id]: { quantity: '-0.149999', averagePrice: '353.1' } });
  expect(Number(sold.costing.cost)).toBeCloseTo(52.97, 2);
  await shop.check('below zero');

  await shop.receive([[chicken, '10', '360']], 30);
  const rows = await trade.kitchen.rows(shop.warehouse);
  expect(rows.get(chicken.id)).toMatchObject({ quantity: '9.850001', cost: '3546.00036', averagePrice: '360' });
  expect((await shop.costsOf(sold.number)).costing, 'the new price for the sale comes with part 6').toEqual(sold.costing);
  await shop.check('after the receipt');
});

test('exactly the numbers of S26: nothing left, one portion, −0.15 kg for 52.97, then 9.85 kg at 360', async ({ shop, trade }) => {
  const chicken = await shop.goods();
  const [everything, caesar] = [await shop.dish([{ stockItemId: chicken.id, quantity: '14.5' }]), await shop.dish([{ stockItemId: chicken.id, quantity: '0.15' }])];
  await shop.open([[chicken, '5', '340']], 200);
  await shop.receive([[chicken, '9.5', '360']], 180);
  await shop.sell(shop.shift([shop.receipt(120, shop.line(everything, '1'))]));
  expect(await shop.readStock()).toEqual({ [chicken.id]: { quantity: '0', cost: '0', averagePrice: null } });

  const sold = await shop.sell(shop.shift([shop.receipt(60, shop.line(caesar, '1'))]));
  expect(sold.costing).toMatchObject({ cost: '52.9655172414', foodCost: '11.8' });
  expect(await shop.readStock()).toEqual({ [chicken.id]: { quantity: '-0.15', cost: '-52.9655172414', averagePrice: '353.1' } });
  const [row] = await trade.stock.api.stock(shop.warehouse);
  expect(row?.quantity, 'as the contract writes it').toBe('-0.15');

  await shop.receive([[chicken, '10', '360']], 30);
  expect(await shop.readStock()).toEqual({ [chicken.id]: { quantity: '9.85', cost: '3546', averagePrice: '360' } });
  expect((await shop.costsOf(sold.number)).costing.cost).toBe('52.9655172414');
  await shop.check('after the receipt');
});

test('S33: a shift with a receipt without a number, loaded again and again, is counted once', async ({ shop, stock, trade }) => {
  const [chicken, tea] = [await shop.goods(), shop.bareDish({ price: '180' })];
  const caesar = await shop.dish([{ stockItemId: chicken.id, quantity: '0.15' }]);
  await shop.open([[chicken, '5', '340']], 200);
  const unnumbered = { ...shop.receipt(50, shop.line(caesar, '2')), number: null };
  const shift = shop.shift([shop.receipt(60, shop.line(caesar, '1')), unnumbered, shop.receipt(40, shop.line(tea, '1'))]);
  const first = await shop.sell(shift);
  expect([first.receiptCount, first.total]).toEqual([3, '1530']);
  expect(first.costing).toEqual({ state: 'calculated', cost: '153', foodCost: '10', revenueWithoutCost: '180' });
  const before = await shop.readStock();

  // The till also gives the receipts in another order now.
  await shop.put({ ...shift, receipts: shift.receipts.toReversed() });
  await stock.shifts.waitForSuccesses(2);

  expect(await trade.api.details(first.id)).toEqual(first);
  expect(await shop.readStock()).toEqual(before);
  expect(await trade.api.correctionsOf(first.id), 'nothing was corrected').toEqual([]);
  await shop.check('after more visits to the till');
});

test('S57: a corrected receipt brings a new version, new costs and an entry of the journal; the earlier version stays', async ({ shop, stock, trade }) => {
  const chicken = await shop.goods();
  const [banquet, plain] = [await shop.dish([{ stockItemId: chicken.id, quantity: '4' }], { price: '83500' }), await shop.dish([{ stockItemId: chicken.id, quantity: '0.15' }], { price: '1000' })];
  await shop.open([[chicken, '10', '340']], 200);
  const other = shop.receipt(60, shop.line(banquet, '1'));
  const wrong = shop.receipt(50, shop.line(plain, '2', '1000'));
  const shift = shop.shift([other, wrong]);
  const before = await shop.sell(shift);
  expect([before.total, before.costing.cost]).toEqual(['84500', '1462']);

  await shop.put({ ...shift, receipts: [other, { ...wrong, lines: [shop.line(plain, '1', '600')] }] });
  const after = await shop.costsOf(shift.number);

  expect([after.id, after.total]).toEqual([before.id, '84100']);
  expect(after.costing.cost, '4.15 kg instead of 4.3').toBe('1411');
  expect(after.versions.map(({ version, receiptCount, total }) => ({ version, receiptCount, total }))).toEqual([
    { version: 2, receiptCount: 2, total: '84100' },
    { version: 1, receiptCount: 2, total: '84500' },
  ]);
  expect(after.versions[1], 'the earlier version is as it was').toEqual(before.versions[0]);
  expect(Date.parse(after.versions[0]?.loadedAt ?? '')).toBeGreaterThan(Date.parse(before.versions[0]?.loadedAt ?? ''));
  await shop.check('after the correction');

  const [entry, ...others] = await trade.api.correctionsOf(after.id);
  expect(others, 'one entry for one new version').toEqual([]);
  expect(entry).toMatchObject({
    action: 'shift_corrected',
    userName: null,
    shift: { id: after.id, number: shift.number, accountingDay: shift.accountingDay },
    total: '84100',
    previousTotal: '84500',
    receiptCount: 2,
    previousReceiptCount: 2,
    lines: [],
  });
  for (const field of ['documentId', 'warehouseName', 'happenedAt']) expect(entry).not.toHaveProperty(field);
  await stock.shifts.waitForSuccesses(2);
  expect(await trade.api.correctionsOf(after.id), 'the same version again is no news').toHaveLength(1);
});

test('S36: two sales at the same moment belong to the days that the till has given to their shifts, and take the recipes of those days', async ({ shop, trade }) => {
  const chicken = await shop.goods();
  const dish = shop.bareDish();
  const [march, april] = [shop.local(4 * 24 * 60).slice(0, 10), shop.local(3 * 24 * 60).slice(0, 10)];
  await shop.recipe(dish, [{ stockItemId: chicken.id, quantity: '0.15' }]);
  await shop.recipe(dish, [{ stockItemId: chicken.id, quantity: '0.2' }], { validFrom: april });
  await shop.open([[chicken, '10', '100']], 6 * 24 * 60);
  const night = { closedAt: `${april}T01:30:00` };
  const evening = shop.shift([{ ...shop.receipt(0, shop.line(dish, '1')), ...night }], {
    accountingDay: march,
    openedAt: `${march}T18:00:00`,
    closedAt: `${april}T02:00:00`,
  });
  const late = shop.shift([{ ...shop.receipt(0, shop.line(dish, '1')), ...night }], {
    accountingDay: april,
    openedAt: `${march}T23:30:00`,
    closedAt: `${april}T03:00:00`,
  });

  await shop.put(evening, late);
  const [first, second] = [await shop.costsOf(evening.number), await shop.costsOf(late.number)];

  expect([first.accountingDay, first.costing.cost]).toEqual([march, '15']);
  expect([second.accountingDay, second.costing.cost]).toEqual([april, '20']);
  expect(momentOf(night.closedAt)).toBeLessThan(Date.now());
  await shop.check('both shifts');
  expect((await trade.kitchen.rows(shop.warehouse)).get(chicken.id)).toMatchObject({ quantity: '9.65', cost: '965' });
});

test('a dish that RMS does not know brings revenue without a cost, and what is missing is named in a fixed order', async ({ shop, trade }) => {
  const [chicken, fresh] = [await shop.goods(), await shop.goods()];
  const known = await shop.dish([{ stockItemId: chicken.id, quantity: '0.15' }]);
  const bare = shop.bareDish({ price: '520' });
  const early = await shop.dish([{ stockItemId: chicken.id, quantity: '1' }, { stockItemId: fresh.id, quantity: '1' }], { price: '300' });
  const stranger: TradeDish = { id: '', code: `чужое-${known.code}`, name: 'Борщ', price: '380' };
  await shop.open([[chicken, '10', '100']], 200);
  const lines = [shop.line(known, '1'), shop.line(bare, '1'), shop.line(early, '1'), shop.line(stranger, '1')];

  const sold = await shop.sell(shop.shift([shop.receipt(60, ...lines)]));

  expect(sold.dishes.map(({ dishCode, sum, cost, problem, dish }) => [dishCode, sum, cost, problem, dish?.name ?? null]), 'the largest sum first').toEqual([
    [bare.code, '520', null, 'no_recipe', bare.name],
    [known.code, '450', '15', null, known.name],
    [stranger.code, '380', null, 'unmatched', null],
    [early.code, '300', null, 'no_price_yet', early.name],
  ]);
  expect(sold.costing).toEqual({ state: 'calculated', cost: '15', foodCost: '0.9', revenueWithoutCost: '1200' });
  expect(sold.taken, 'the chicken of the third dish is taken all the same').toMatchObject([{ stockItemId: chicken.id, quantity: '1.15', cost: '115' }]);
  await shop.check('four dishes');

  // The same dishes at a till that RMS has never heard of: nothing is taken, and the first problem in the order counts.
  const elsewhere = new Shop(trade, { isUnknown: true });
  elsewhere.knows([known, bare, early]);
  const recipes = [known, early].map((dish) => ({ id: '', dishId: dish.id, validFrom: '2020-01-01', output: '1', ingredients: [] }));
  elsewhere.knows([], [], recipes);
  const unknown = await elsewhere.sell(elsewhere.shift([elsewhere.receipt(60, ...lines)]));
  expect(unknown.pointOfSale).toBeNull();
  expect(unknown.dishes.map(({ problem }) => problem)).toEqual(['no_recipe', 'no_warehouse', 'unmatched', 'no_warehouse']);
  expect(unknown.costing).toEqual({ state: 'calculated', cost: null, foodCost: null, revenueWithoutCost: '1650' });
  expect(unknown.taken).toEqual([]);
  expect(await elsewhere.readStock()).toEqual({});
});

test('group M: the two dishes of the default till are matched, the others are not', async ({ stock, trade }) => {
  const { dishes } = await trade.api.dishes();
  const [caesar, pasta] = [CAESAR, PASTA].map(({ name }) => dishes.find((dish) => dish.name === name));
  expect(caesar).toMatchObject({ brandName: 'Лукошко Пицца', price: '450', recipes: [{ validFrom: '2026-01-01', output: '1' }] });
  expect(caesar?.recipes[0]?.ingredients.map(({ name, unit, quantity, kind }) => [name, unit, quantity, kind])).toEqual([
    [CHICKEN, 'kg', '0.15', 'goods'],
    [SAUCE, 'kg', '0.03', 'preparation'],
  ]);
  expect(pasta).toMatchObject({ brandName: 'Лукошко Пицца', price: '520', recipes: [] });
  expect((await stock.api.wholeAuditLog()).filter((entry) => JSON.stringify(entry).includes('"Салат «Цезарь»"')), 'the command writes no history').toEqual([]);
});
