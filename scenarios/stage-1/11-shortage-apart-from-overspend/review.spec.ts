import { readRows } from '../../support/database.js';
import { Shop } from '../../support/sales-system.js';
import { reviewOf } from '../../support/shortages-api.js';
import { expect, hours, Shelf, test } from '../../support/shortages-system.js';
import { fourKilograms, S4 } from '../../support/stock-counts-system.js';
import { OLGA } from '../../support/stock-system.js';

/** Somebody has looked at what is missing: one, several, all. It goes off the list, and nothing else in RMS changes. */
test.describe.configure({ mode: 'default', timeout: 120_000 });

const MOST_AT_ONCE = 200;

test('one of three, then two at once: the others stay as they are', async ({ shelf }) => {
  const { shop } = shelf;
  const [oil, salt, rice] = [await shop.goods('l'), await shop.goods(), await shop.goods()];
  await shop.open([[oil, '10', '100'], [salt, '10', '10'], [rice, '10', '50']], 300);
  await shelf.count([[oil, '9'], [salt, '7'], [rice, '8']], 60);
  expect(await shelf.api.of(shop.warehouse)).toMatchObject({ cost: '230', items: [{ name: oil.name, cost: '100' }, { name: rice.name, cost: '100' }, { name: salt.name, cost: '30' }].toSorted((one, other) => Number(other.cost) - Number(one.cost) || (one.name < other.name ? -1 : 1)) });
  await shelf.review([rice]);
  expect((await shelf.api.of(shop.warehouse))?.cost).toBe('130');
  await shelf.check('the rice was reviewed');
  await shelf.review([oil, salt]);
  await shelf.expectNothing('and then the others');
});

test('shortages of two warehouses in one review, and the same item in both', async ({ shelf, trade }) => {
  const { shop } = shelf;
  const other = new Shelf(new Shop(trade));
  const oil = await shop.goods('l');
  other.shop.knows([], [{ ...oil, kind: 'goods' }]);
  await shop.open([[oil, '10', '100']], 300);
  await other.shop.open([[oil, '10', '70']], 300);
  await shelf.count([[oil, '9']], 60);
  await other.count([[oil, '8']], 60);
  const both = [shelf.openOf(oil), other.openOf(oil)];
  const user = await trade.stock.user();
  const body = reviewOf(both);
  expect((await shelf.api.send(body, user)).status).toBe(201);
  shelf.rememberReview(both.slice(0, 1), user.name);
  other.rememberReview(both.slice(1), user.name);
  await shelf.expectNothing('here');
  await other.expectNothing('and there');
  const entries = await shelf.api.entriesAbout(oil);
  expect(entries, 'one review is one entry').toHaveLength(1);
  expect(entries[0]?.['lines']).toEqual(expect.arrayContaining([shop, other.shop].map(({ warehouse }) => expect.objectContaining({ stockItemId: oil.id, warehouseName: warehouse.name }))));
});

test('a review of one shortage of an item leaves its other one open', async ({ shelf, stock }) => {
  const { shop } = shelf;
  const oil = await shop.goods('l');
  await shop.open([[oil, '10', '100']], hours(90));
  await shelf.count([[oil, '9']], hours(60));
  await shelf.count([[oil, '7']], hours(20));
  const [larger, smaller] = shelf.open();
  if (!larger || !smaller) throw new Error('Two shortages');
  const user = await stock.user();
  expect((await shelf.api.send(reviewOf([larger]), user)).status).toBe(201);
  shelf.rememberReview([larger], user.name);
  expect(await shelf.shown(oil)).toMatchObject({ countId: smaller.countId, quantity: '1' });
  await shelf.check('the older one is still open');
});

test('every count of the run is reviewed, a surplus in it too: 32, 3.2, and then the next count begins anew', async ({ shelf, trade }) => {
  const { shop } = shelf;
  const { chicken } = await fourKilograms(shop);
  const counts = [await shelf.count([[chicken, '32']], S4.count), await shelf.count([[chicken, '3.2']], S4.count - 1)];
  const { id } = await shelf.review([chicken]);
  await shelf.expectNothing('0.8 kg were looked at');
  const lines = readRows(trade.container, 'rms.shortage_review_lines').filter((row) => row['review_id'] === id);
  expect(new Map(lines.map((row) => [row['document_id'], Number(row['quantity_difference'])]))).toEqual(new Map([[counts[0], 28], [counts[1], -28.8]]));

  await shelf.count([[chicken, '3']], S4.count - 2);
  expect(await shelf.shown(chicken)).toMatchObject({ quantity: '0.2', since: { at: shop.iso(S4.count - 1), isFirst: false }, previousSurplus: null });
  await shelf.check('a minute later');
});

test('a surplus from before a reviewed count is not told any more', async ({ shelf }) => {
  const { shop } = shelf;
  const oil = await shop.goods('l');
  await shop.open([[oil, '10', '100']], hours(90));
  await shelf.count([[oil, '12']], hours(60));
  await shelf.count([[oil, '9']], hours(40));
  expect(await shelf.shown(oil)).toMatchObject({ quantity: '3', previousSurplus: { quantity: '2' } });
  await shelf.review([oil]);
  await shelf.count([[oil, '8']], hours(20));
  expect(await shelf.shown(oil)).toMatchObject({ quantity: '1', since: { at: shop.iso(hours(40)), isFirst: false }, previousSurplus: null });
  await shelf.check('the reviewed count stands between them');
});

test('a review writes itself and its entry of the journal and touches no other table', async ({ shelf, trade, stock }) => {
  const { shop } = shelf;
  const { chicken, shift } = await fourKilograms(shop);
  await shelf.count([[chicken, '3.2']], S4.count);
  const costs = await shop.costsOf(shift);
  await stock.shifts.waitUntilCalculated();
  const added = await trade.kitchen.tablesAddedTo(async () => {
    await shelf.review([chicken], await stock.user(OLGA));
  });
  expect([...added.keys()].toSorted()).toEqual(['rms.audit_log', 'rms.shortage_review_lines', 'rms.shortage_reviews']);
  expect(await shop.costsOf(shift), 'the costs of what was sold').toEqual(costs);
  await shop.check('stock, sales and counts');
});

test('a quantity with ten decimal places goes there and back without losing a digit', async ({ shelf, trade }) => {
  const { shop } = shelf;
  const [oil, sauce] = [await shop.goods('l'), await shop.preparation()];
  await shop.open([[oil, '10', '100']], 300);
  // Three portions of a sauce whose recipe gives seven: 0.4285714285 litres.
  const recipe = await trade.kitchen.recipe(sauce, '7', [{ stockItemId: oil.id, quantity: '1' }]);
  await shop.cook(recipe, '3', 200);
  await shelf.count([[oil, '9.5']], 60);
  expect((await shelf.shown(oil)).quantity).toBe('0.0714285715');
  await shelf.check('0.07 litres');
  await shelf.review([oil]);
  await shelf.expectNothing('exactly this quantity');
});

test(`${MOST_AT_ONCE} shortages go at once`, async ({ shelf, trade }) => {
  test.setTimeout(180_000);
  const { shop } = shelf;
  const items = await trade.kitchen.manyGoods(MOST_AT_ONCE);
  shop.knows([], items.map((item) => ({ ...item, unit: 'kg', kind: 'goods' })));
  await shop.open(items.map((item, index) => [item, '10', String(index + 1)] as const), 300);
  await shelf.count(items.map((item) => [item, '9'] as const), 60);
  await shelf.check('two hundred');
  await shelf.review();
  await shelf.expectNothing('all of them');
  expect((await shelf.api.entriesAbout(...items.slice(0, 1)))[0]?.['lines']).toHaveLength(MOST_AT_ONCE);
});
