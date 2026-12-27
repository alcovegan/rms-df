import { take } from '../../support/kitchen-api.js';
import { expect, hours, test } from '../../support/shortages-system.js';
import { fourKilograms, S4 } from '../../support/stock-counts-system.js';
import { ANNA, OLGA } from '../../support/stock-system.js';

/**
 * What was counted stays, and what is missing follows from the documents. So whatever comes late changes a shortage, and
 * one that somebody has reviewed is open again as soon as another quantity is missing.
 */
test.describe.configure({ mode: 'default', timeout: 120_000 });

test('a delivery from before the count that is recorded late: more is missing', async ({ shelf }) => {
  const { chicken } = await fourKilograms(shelf.shop);
  await shelf.count([[chicken, '3.2']], S4.count);
  await shelf.shop.receive([[chicken, '1', '360']], 60);
  // 1772.4137931034 for 5 kg, and 1.8 of them.
  expect(await shelf.shown(chicken)).toMatchObject({ quantity: '1.8', cost: '638.0689655172', reviewedBefore: null });
  await shelf.check('nobody had reviewed it');
});

test('a sale from before the count that arrives late: nothing is missing any more', async ({ shelf }) => {
  const { shop } = shelf;
  const chicken = await shop.goods();
  const dish = await shop.dish([take(chicken, '0.15')]);
  await shop.open([[chicken, '4.7', '340']], S4.opening);
  await shelf.count([[chicken, '3.2']], S4.count);
  expect(await shelf.shown(chicken)).toMatchObject({ quantity: '1.5', cost: '510' });

  const shift = shop.shift([shop.receipt(S4.sales, shop.line(dish, '4'))]);
  await shop.sell(shift);
  expect(await shelf.shown(chicken)).toMatchObject({ quantity: '0.9', cost: '306' });
  await shelf.check('four portions have arrived');

  await shop.sell({ ...shift, receipts: [...shift.receipts, shop.receipt(S4.sales - 5, shop.line(dish, '6'))] });
  await shelf.expectNothing('all ten portions, and everything is there');
});

test('a corrected price changes the money of an open shortage and not its quantity', async ({ shelf }) => {
  const { chicken, delivery } = await fourKilograms(shelf.shop);
  await shelf.count([[chicken, '3.2']], S4.count);
  await shelf.shop.correct('goods_receipt', delivery, { 1: '370' });
  expect(await shelf.shown(chicken)).toMatchObject({ quantity: '0.8', cost: '287.724137931', reviewedBefore: null });
  await shelf.check('dearer');
});

test('reviewed and then a late delivery: more is missing than anybody has looked at, so it is open again and says what it was', async ({ shelf, stock }) => {
  const { chicken } = await fourKilograms(shelf.shop);
  await shelf.count([[chicken, '3.2']], S4.count, await stock.user(ANNA));
  await shelf.review([chicken], await stock.user(OLGA));
  await shelf.expectNothing('reviewed');
  const { at } = (await shelf.api.entriesAbout(chicken))[0] ?? {};

  await shelf.shop.receive([[chicken, '1', '360']], 60);

  const again = await shelf.shown(chicken);
  expect(again).toMatchObject({ quantity: '1.8', cost: '638.0689655172', userName: ANNA, since: { isFirst: true }, reviewedBefore: { quantity: '0.8', userName: OLGA } });
  expect(Math.abs(Date.parse(again.reviewedBefore?.at ?? '') - Date.parse(String(at))), 'the moment of the review by the clock of the database').toBeLessThan(5_000);
  await shelf.check('open again');

  await shelf.review([chicken], await stock.user(ANNA));
  await shelf.expectNothing('reviewed as it is now');
  await shelf.shop.receive([[chicken, '0.5', '360']], 50);
  expect(await shelf.shown(chicken), 'the last review is told, not the first').toMatchObject({ quantity: '2.3', reviewedBefore: { quantity: '1.8', userName: ANNA } });
  expect(await shelf.api.entriesAbout(chicken), 'the journal keeps both').toHaveLength(2);
  await shelf.check('and once more');
});

test('reviewed and then a late sale: less is missing, that is another quantity too', async ({ shelf }) => {
  const { shop } = shelf;
  const oil = await shop.goods('l');
  const dish = await shop.dish([take(oil, '0.25')]);
  await shop.open([[oil, '10', '100']], 300);
  await shelf.count([[oil, '8']], 60);
  await shelf.review([oil]);

  const shift = shop.shift([shop.receipt(200, shop.line(dish, '2'))]);
  await shop.sell(shift);
  expect(await shelf.shown(oil)).toMatchObject({ quantity: '1.5', cost: '150', reviewedBefore: { quantity: '2' } });
  await shelf.check('half a litre was sold');

  await shop.sell({ ...shift, receipts: [...shift.receipts, shop.receipt(190, shop.line(dish, '8'))] });
  await shelf.expectNothing('all of it was sold, so nothing is missing and nobody has to look again');
});

test('a corrected price opens nothing again', async ({ shelf }) => {
  const { chicken, delivery } = await fourKilograms(shelf.shop);
  await shelf.count([[chicken, '3.2']], S4.count);
  await shelf.review([chicken]);
  await shelf.shop.correct('goods_receipt', delivery, { 1: '999.99' });
  await shelf.expectNothing('the same 0.8 kg, only dearer');
  const [entry] = await shelf.api.entriesAbout(chicken);
  expect(entry, 'the journal says what it was worth then').toMatchObject({ lines: [{ quantity: '0.8', cost: '282.4827586207' }] });
});

test('what comes late after the count or after a later one leaves a review alone', async ({ shelf }) => {
  const { shop } = shelf;
  const oil = await shop.goods('l');
  const dish = await shop.dish([take(oil, '1')]);
  await shop.open([[oil, '10', '100']], hours(60));
  await shelf.count([[oil, '8']], hours(40));
  await shelf.review([oil]);
  await shop.receive([[oil, '5', '120']], hours(20));
  await shop.sell(shop.shift([shop.receipt(hours(19), shop.line(dish, '3'))]));
  await shelf.expectNothing('all of that has happened after the count');

  await shelf.count([[oil, '9']], hours(10));
  expect(await shelf.shown(oil), 'the next period begins at the reviewed count').toMatchObject({ quantity: '1', since: { at: shop.iso(hours(40)), isFirst: false }, reviewedBefore: null });
  await shop.receive([[oil, '1', '100']], hours(15));
  expect(await shelf.shown(oil)).toMatchObject({ quantity: '2' });
  await shelf.check('only the second one has grown');
});

test('a count right after a reviewed one is a shortage of its own, however close it is', async ({ shelf }) => {
  const { shop } = shelf;
  const oil = await shop.goods('l');
  await shop.open([[oil, '10', '100']], hours(20));
  await shelf.count([[oil, '8']], 90);
  await shelf.review([oil]);
  await shelf.count([[oil, '7.7']], 60);
  expect(await shelf.shown(oil)).toMatchObject({ quantity: '0.3', cost: '30', since: { at: shop.iso(90), isFirst: false }, previousSurplus: null, reviewedBefore: null });
  await shelf.check('half an hour later');
});

test('a reviewed count keeps the one before it and the one after it apart, although all three are close', async ({ shelf }) => {
  const { shop } = shelf;
  const oil = await shop.goods('l');
  await shop.open([[oil, '10', '100']], hours(20));
  await shelf.count([[oil, '9']], 180);
  await shelf.review([oil]);
  await shelf.count([[oil, '7']], 120);
  await shelf.review([oil]);
  await shelf.count([[oil, '6.5']], 60);
  // Each of the first two was reviewed on its own, and only the first one changes.
  await shop.receive([[oil, '3', '100']], 240);

  const items = (await shelf.api.of(shop.warehouse))?.items ?? [];
  expect(items.map(({ quantity, since, reviewedBefore }) => [quantity, since.isFirst, reviewedBefore?.quantity ?? null])).toEqual([['4', true, '1'], ['0.5', false, null]]);
  await shelf.check('two shortages and a reviewed one between them');
});

test.describe('32 typed, then 3.2, and reviewed at 0.8 kg: what was reviewed together opens together', () => {
  test('a sale of 0.15 kg from between them comes late: 0.65 kg are open, and never 28.65', async ({ shelf }) => {
    const { shop } = shelf;
    const { chicken } = await fourKilograms(shop);
    await shelf.count([[chicken, '32']], 60);
    const last = await shelf.count([[chicken, '3.2']], 40);
    await shelf.review([chicken]);
    const dish = await shop.dish([take(chicken, '0.15')]);
    await shop.sell(shop.shift([shop.receipt(50, shop.line(dish, '1'))]));

    // By the books 4 kg, 0.15 of them were sold: + 28 and - 28.65, 0.65 kg at 353.10…
    const again = await shelf.shown(chicken);
    expect(again).toMatchObject({ countId: last, quantity: '0.65', since: { isFirst: true }, previousSurplus: null, reviewedBefore: { quantity: '0.8' } });
    expect(Number(again.cost)).toBeCloseTo(229.52, 2);
    await shelf.check('the sale has arrived');
    await shelf.review([chicken]);
    await shelf.expectNothing('reviewed as it is now');
  });

  test('a delivery of 1 kg from before both comes late: 1.8 kg are open, although the second count has found the same as before', async ({ shelf }) => {
    const { shop } = shelf;
    const { chicken } = await fourKilograms(shop);
    await shelf.count([[chicken, '32']], 60);
    const last = await shelf.count([[chicken, '3.2']], 40);
    await shelf.review([chicken]);
    await shop.receive([[chicken, '1', '360']], 100);

    const again = await shelf.shown(chicken);
    expect(again).toMatchObject({ countId: last, quantity: '1.8', since: { isFirst: true }, previousSurplus: null, reviewedBefore: { quantity: '0.8' } });
    expect(Number(again.cost)).toBeCloseTo(638.07, 2);
    await shelf.check('the delivery is recorded');
  });

  test('another item of the same review stays reviewed', async ({ shelf }) => {
    const { shop } = shelf;
    const [oil, salt] = [await shop.goods('l'), await shop.goods()];
    await shop.open([[oil, '10', '100'], [salt, '10', '10']], 300);
    await shelf.count([[oil, '9'], [salt, '8']], 60);
    await shelf.review([oil, salt]);
    await shop.receive([[oil, '1', '100']], 200);
    expect((await shelf.api.of(shop.warehouse))?.items.map(({ name }) => name)).toEqual([oil.name]);
    await shelf.check('only the oil');
  });
});

test('two shortages of one item in one review: only the one that has changed comes back', async ({ shelf, stock }) => {
  const { shop } = shelf;
  const oil = await shop.goods('l');
  await shop.open([[oil, '10', '100']], hours(90));
  await shelf.count([[oil, '9']], hours(60));
  await shelf.count([[oil, '7']], hours(20));
  await shelf.review([oil], await stock.user(OLGA));
  await shelf.expectNothing('both were reviewed in one go');
  expect(await shelf.api.entriesAbout(oil)).toHaveLength(1);

  await shop.receive([[oil, '0.5', '100']], hours(40));
  expect(await shelf.shown(oil), 'the later one').toMatchObject({ quantity: '2.5', since: { at: shop.iso(hours(60)), isFirst: false }, reviewedBefore: { quantity: '2', userName: OLGA } });
  await shelf.check('the earlier one stays reviewed');

  await shelf.review([oil], await stock.user(ANNA));
  await shop.receive([[oil, '0.25', '100']], hours(70));
  expect(await shelf.shown(oil), 'and now the earlier one').toMatchObject({ quantity: '1.25', since: { at: shop.iso(hours(90)), isFirst: true }, reviewedBefore: { quantity: '1', userName: OLGA } });
  await shelf.check('the later one stays reviewed');
});

test('only the last review counts: back at the quantity of an earlier one, the shortage is open', async ({ shelf }) => {
  const { shop } = shelf;
  const oil = await shop.goods('l');
  const dish = await shop.dish([take(oil, '0.25')]);
  await shop.open([[oil, '10', '100']], 300);
  await shelf.count([[oil, '8']], 60);
  await shelf.review([oil]);
  await shop.sell(shop.shift([shop.receipt(200, shop.line(dish, '2'))]));
  await shelf.review([oil]);
  await shelf.expectNothing('reviewed at 2 litres and then at 1.5');

  await shop.receive([[oil, '0.5', '100']], 250);

  expect(await shelf.shown(oil)).toMatchObject({ quantity: '2', cost: '200', reviewedBefore: { quantity: '1.5' } });
  await shelf.check('two litres once more');
});

test('calculated anew, everything is as it was: what is open, what was reviewed, and what has changed since', async ({ shelf, trade }) => {
  const { shop } = shelf;
  const [oil, salt, rice] = [await shop.goods('l'), await shop.goods(), await shop.goods()];
  await shop.open([[oil, '10', '100'], [salt, '10', '10'], [rice, '10', '50']], hours(40));
  await shelf.count([[oil, '32'], [salt, '9'], [rice, '9']], hours(20));
  await shelf.count([[oil, '7']], hours(19));
  await shelf.review([salt, rice]);
  await shop.receive([[rice, '0.5', '50']], hours(30));
  const before = await shelf.api.of(shop.warehouse);
  expect(before?.items.map(({ name, quantity, reviewedBefore }) => [name, quantity, reviewedBefore?.quantity ?? null])).toEqual([[oil.name, '3', null], [rice.name, '1.5', '1']]);

  await trade.kitchen.recalculate();

  expect(await shelf.api.of(shop.warehouse)).toEqual(before);
  await shelf.check('after pnpm stock:recalculate');
  await shop.check('and the counts');
});
