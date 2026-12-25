import { answerText } from '../../support/kitchen-system.js';
import { cookingOf, recipeOf, take } from '../../support/kitchen-api.js';
import { expect, Shop, test } from '../../support/sales-system.js';
import type { StockItem } from '../../support/stock-api.js';
import { trainingShift } from '../../support/training-shifts.js';

/** When a sale has happened decides what it costs. The numbers are chosen so that another order shows in the last digit. */
test.describe.configure({ mode: 'default', timeout: 90_000 });

const DAY = 24 * 60;

test('a sale costs what the stock was worth at that moment, whenever the documents were recorded', async ({ shop }) => {
  const chicken = await shop.goods();
  const dish = await shop.dish([take(chicken, '1')]);
  await shop.open([[chicken, '10', '100']], 300);
  const [first, second, third] = [shop.receipt(250, shop.line(dish, '1')), shop.receipt(150, shop.line(dish, '1')), shop.receipt(50, shop.line(dish, '1'))];
  await shop.sell(shop.shift([third, first, second]));
  await shop.check('one price');

  await shop.receive([[chicken, '9', '200']], 200);
  await shop.check('a late receipt between the first and the second sale');
  await shop.receive([[chicken, '17', '300']], 100);
  const [shown] = [...shop.exact().shifts.values()];
  // 100, then 9 kg for 900 and 9 for 1800, then 17 kg for 2550 and 17 for 5100.
  expect(shown?.costing.cost).toBe('475');
  await shop.check('another one between the second and the third');
});

test('at the same moment documents of people come first, also those that were recorded after the sale', async ({ shop }) => {
  const [chicken, fresh] = [await shop.goods(), await shop.goods()];
  const dish = await shop.dish([take(chicken, '1'), take(fresh, '1')]);
  await shop.open([[chicken, '1', '100']], 100);
  const sold = await shop.sell(shop.shift([shop.receipt(60, shop.line(dish, '1'))]));
  expect(sold.dishes[0]?.problem).toBe('no_price_yet');

  await shop.receive([[chicken, '1', '200']], 60);
  await shop.open([[fresh, '5', '10']], 60);

  const after = await shop.costsOf(sold.number);
  expect(after.costing.cost, '150 for the chicken, and the fresh one has its first document in time').toBe('160');
  await shop.check('two documents of the moment of the sale');
});

/**
 * So many thousandths come on top of 6 kg, at another price. Together the nine averages tell all 24 orders of four sales
 * apart in the last digits.
 */
const TELLING_THOUSANDTHS = ['0.003', '0.004', '0.008', '0.013', '0.014', '0.023', '0.037', '0.112', '0.142'];
const PORTIONS = ['1', '2', '1.5', '0.7'];

async function stockTellingGoods(shop: Shop): Promise<StockItem[]> {
  const goods = await Promise.all(TELLING_THOUSANDTHS.map(() => shop.goods()));
  await shop.open(goods.map((item) => [item, '6', '10'] as const), 100);
  await shop.receive(goods.map((item, index) => [item, TELLING_THOUSANDTHS[index] ?? '', '33.37'] as const), 90);
  return goods;
}

test('sales of one moment in several shifts go by the ids that the till has given to the shifts', async ({ shop }) => {
  const dish = await shop.dish((await stockTellingGoods(shop)).map((item) => take(item, '1')));

  await shop.put(...PORTIONS.map((quantity) => shop.shift([shop.receipt(60, shop.line(dish, quantity))])));

  await shop.check('four shifts');
});

test('sales of one moment in one shift go by the code of the dish', async ({ shop }) => {
  const ingredients = (await stockTellingGoods(shop)).map((item) => take(item, '1'));
  const dishes = await Promise.all(PORTIONS.map(() => shop.dish(ingredients)));

  await shop.sell(shop.shift([shop.receipt(60, ...dishes.map((dish, index) => shop.line(dish, PORTIONS[index] ?? '')))]));

  await shop.check('four dishes');
});

test('equal dishes of receipts that were paid at the same moment are one sale', async ({ shop, trade }) => {
  const oil = await shop.goods('l');
  // A third of 0.2 is cut after ten places: once for two portions and not twice for one.
  const dish = await shop.dish([take(oil, '0.2')], { output: '3' });
  await shop.open([[oil, '7', '10']], 100);

  const sold = await shop.sell(shop.shift([shop.receipt(60, shop.line(dish, '1')), shop.receipt(60, shop.line(dish, '1'))]));

  expect(sold.receiptCount).toBe(2);
  expect(sold.taken).toMatchObject([{ quantity: '0.1333333333', cost: '1.333333333' }]);
  await shop.check('two receipts, one sale');

  // One second apart they are two.
  const apart = shop.receipt(60, shop.line(dish, '1'));
  const later = { ...shop.receipt(60, shop.line(dish, '1')), closedAt: apart.closedAt?.replace(/\d\d$/, (seconds) => (seconds === '00' ? '01' : '00')) ?? '' };
  const separate = await shop.sell(shop.shift([apart, later]));
  expect(separate.taken).toMatchObject([{ quantity: '0.1333333332' }]);
  await shop.check('two receipts, two sales');
  expect((await trade.kitchen.rows(shop.warehouse)).get(oil.id)).toMatchObject({ quantity: '6.7333333335' });
});

test('a number that comes twice and receipts without a number take the latest moment of theirs', async ({ shop }) => {
  const oil = await shop.goods('l');
  const dish = await shop.dish([take(oil, '1')]);
  await shop.open([[oil, '20', '100']], 200);
  await shop.receive([[oil, '20', '200']], 100);
  await shop.receive([[oil, '40', '300']], 50);
  // Not theirs any more: the shift is closed only after it.
  await shop.receive([[oil, '40', '900']], 10);
  const early = shop.receipt(150, shop.line(dish, '1'));
  const twice = { ...shop.receipt(80, shop.line(dish, '2')), number: early.number };
  const unnumbered = [{ ...shop.receipt(160, shop.line(dish, '4')), number: null }, { ...shop.receipt(30, shop.line(dish, '8')), number: null }];

  const sold = await shop.sell(shop.shift([early, twice, ...unnumbered]));

  // Three litres at 150 before the third delivery, and twelve of 77 litres for 17550 after it.
  expect(sold.costing.cost).toBe('3185.0649350649');
  await shop.check('four receipts at two moments');
});

test('parts of a second count too', async ({ shop }) => {
  const oil = await shop.goods('l');
  const dish = await shop.dish([take(oil, '1')]);
  await shop.open([[oil, '10', '100']], 100);
  const paid = { ...shop.receipt(60, shop.line(dish, '1')), closedAt: `${shop.local(60)}.618` };
  await shop.sell(shop.shift([paid]));
  const at = Date.parse(shop.iso(60));

  await shop.receive([[oil, '10', '200']], (Date.parse(shop.iso(0)) - at - 617) / 60_000);
  await shop.receive([[oil, '10', '900']], (Date.parse(shop.iso(0)) - at - 619) / 60_000);

  await shop.check('one delivery a thousandth of a second before the sale and one after it');
  expect([...shop.exact().shifts.values()][0]?.costing.cost).toBe('150');
});

test('a receipt that does not say when it was paid was paid when the shift was closed', async ({ shop, stock }) => {
  const oil = await shop.goods('l');
  const dish = await shop.dish([take(oil, '1')]);
  await shop.open([[oil, '1', '100']], 300);
  await shop.receive([[oil, '1', '300']], 90);
  await shop.receive([[oil, '1', '800']], 30);
  const { closedAt: _moment, ...silent } = shop.receipt(0, shop.line(dish, '1'));

  const shift = shop.shift([{ ...silent, closedAt: shop.local(60) }], { closedAt: shop.local(60) });
  await stock.till.putShifts({ ...shift, receipts: [silent] });
  const { costing } = await shop.trade.api.waitForCosts(shift.number);

  expect(costing.cost).toBe('200');
});

test('several tills in one visit: every shift takes from the warehouse of its own point of sale', async ({ shop, trade }) => {
  const other = new Shop(trade);
  const oil = await shop.goods('l');
  const dish = await shop.dish([take(oil, '1')]);
  await shop.open([[oil, '10', '100']], 100);
  await other.open([[oil, '10', '700']], 100);
  const [here, there] = [shop.shift([shop.receipt(60, shop.line(dish, '1'))]), other.shift([other.receipt(60, shop.line(dish, '2'))])];
  // Two points of sale of one warehouse as well.
  const kiosk = trade.pointOfSale(shop.warehouse);
  const atKiosk = shop.shift([shop.receipt(50, shop.line(dish, '3'))], { pointOfSale: kiosk.id });
  const nowhere = trainingShift({ pointOfSale: '01990000-0000-4000-8000-0000000000ff', receipts: [shop.receipt(60, shop.line(dish, '4'))] });

  await trade.stock.till.putShifts(here, there, atKiosk, nowhere);

  const read = async (number: number) => {
    const { costing, pointOfSale } = await trade.api.waitForCosts(number);
    return [costing.cost, pointOfSale?.name ?? null, pointOfSale?.warehouseName ?? null];
  };
  expect(await read(here.number)).toEqual(['100', shop.point.name, shop.warehouse.name]);
  expect(await read(there.number)).toEqual(['1400', other.point.name, other.warehouse.name]);
  expect(await read(atKiosk.number)).toEqual(['300', kiosk.name, shop.warehouse.name]);
  expect(await read(nowhere.number)).toEqual([null, null, null]);
  expect(await shop.readStock()).toEqual({ [oil.id]: { quantity: '6', cost: '600', averagePrice: '100' } });
  expect(await other.readStock()).toEqual({ [oil.id]: { quantity: '8', cost: '5600', averagePrice: '700' } });
});

test('a cooking at the moment of a sale is a document of people too: the sauce is there in time', async ({ shop, trade }) => {
  const [oil, sauce] = [await shop.goods('l'), await shop.preparation()];
  const recipe = await trade.kitchen.recipe(sauce, '1', [take(oil, '1')]);
  const dish = await shop.dish([take(sauce, '0.5'), take(oil, '1')]);
  await shop.open([[oil, '4', '100']], 2 * DAY);
  await shop.sell(shop.shift([shop.receipt(DAY, shop.line(dish, '1'))], { openedAt: shop.local(DAY + 300) }));
  await shop.cook(recipe, '2', DAY);
  await shop.check('cooked at the moment of the sale');
  expect([...shop.exact().shifts.values()][0]?.costing).toMatchObject({ cost: '150', revenueWithoutCost: '0' });

  // Another sauce at that moment would need more than the sale has left.
  const tooMuch = cookingOf(shop.warehouse, recipeOf(sauce, '1', []), '2', { happenedAt: shop.iso(DAY), recipeId: recipe.id });
  const answer = await trade.kitchen.api.sendCooking(tooMuch, await trade.stock.user());
  expect(answer.body, answerText(answer)).toMatchObject({ error: 'not_enough', shortages: [{ needed: '2', available: '1' }] });
});
