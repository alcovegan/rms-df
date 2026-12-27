import { query, queryInBackground } from '../../support/database.js';
import { take } from '../../support/kitchen-api.js';
import { Desk, expect, strangeDish, test } from '../../support/to-deal-with-system.js';
import { waitFor } from '../../support/waiting.js';

/**
 * Everything of one answer belongs to one moment, as in tickets 10 and 11: the scenario holds one table after the other for
 * half a second and then changes names, prices, quantities and the review in one transaction.
 */
test.describe.configure({ mode: 'default', timeout: 240_000 });

const HELD_SECONDS = 0.6;
const TABLES = ['warehouses', 'venues', 'stock_items', 'documents', 'document_versions', 'document_lines', 'stock_balances', 'costed_sales', 'shift_versions', 'points_of_sale', 'price_rise_reviews', 'price_rise_review_lines'] as const;

test('while names, prices, balances and a review change, every answer is from before or from after, never a mixture', async ({ venue }) => {
  const shop = venue.shop();
  const desk = new Desk(shop);
  const [oil, salt, milk] = [await shop.goods('l'), await shop.goods(), await shop.goods('l')];
  await shop.receive([[oil, '10', '100'], [salt, '10', '100']], 600);
  const last = await shop.receive([[oil, '10', '120'], [salt, '10', '130']], 500);
  const { id: review } = await desk.review([salt]);
  const dish = await shop.dish([take(milk, '1')]);
  await shop.open([[milk, '1', '80']], 400);
  const stranger = strangeDish();
  const { id: shift } = await shop.sell(shop.shift([shop.receipt(300, shop.line(dish, '5'), { dishCode: stranger.code, dishName: stranger.name, quantity: '1', sum: '300' })]));
  await desk.check('at first');

  const { container } = venue.trade;
  const { warehouse, point } = shop;
  // The review of the salt follows its price, so the salt is open only in a mixture. Everything is taken back in the end.
  const change = (word: string, more: number): string => `
    update rms.warehouses set name = '${warehouse.name}${word}' where id = '${warehouse.id}';
    update rms.venues set name = '${venue.name}${word}' where id = '${venue.id}';
    update rms.points_of_sale set name = '${point.name}${word}' where id = '${point.id}';
    update rms.stock_items set name = '${oil.name}${word}' where id = '${oil.id}';
    update rms.stock_items set name = '${milk.name}${word}' where id = '${milk.id}';
    update rms.document_lines set price = price + ${more} where document_version_id in (select id from rms.document_versions where document_id = '${last}');
    update rms.price_rise_review_lines set price = price + ${more} where review_id = '${review}';
    update rms.stock_balances set quantity = quantity - ${more} where warehouse_id = '${warehouse.id}' and stock_item_id = '${milk.id}';
    update rms.costed_sales set sum = sum + ${more} where shift_id = '${shift}' and dish_code = '${stranger.code}';`;
  const [there, back] = [change(' сегодня', 1), change('', -1)];

  const read = async () => {
    const { priceRises, belowZero, unknownDishes } = await desk.api.toDealWith();
    const isHere = ({ warehouseId }: { readonly warehouseId: string }) => warehouseId === warehouse.id;
    return { priceRises: priceRises.filter(isHere), belowZero: belowZero.filter(isHere), unknownDishes: unknownDishes.filter(({ venueId }) => venueId === venue.id) };
  };
  const before = await read();
  query(container, `begin; ${there} commit`);
  const after = await read();
  query(container, `begin; ${back} commit`);
  expect(await read(), 'there and back').toEqual(before);
  for (const [side, price, quantity] of [[before, 120, '-4'], [after, 121, '-5']] as const) {
    expect(side.priceRises.map((one) => [one.stockItemId, Number(one.price)])).toEqual([[oil.id, price]]);
    expect(side.belowZero.map((one) => one.quantity)).toEqual([quantity]);
  }
  expect(after.unknownDishes, 'the name of the till too').not.toEqual(before.unknownDishes);

  for (const table of TABLES) {
    for (const [side, sql, from, to] of [['there', there, before, after], ['back', back, after, before]] as const) {
      const held = queryInBackground(container, `begin; lock table rms.${table} in access exclusive mode; select pg_sleep(${HELD_SECONDS}); ${sql} commit`);
      await waitFor(`${table} is held`, 5_000, () => (query(container, `select count(*) from pg_locks where relation = 'rms.${table}'::regclass and mode = 'AccessExclusiveLock' and granted`) === '1' ? true : undefined));
      const answer = await read();
      await held;
      const isWhole = [from, to].some((whole) => JSON.stringify(whole) === JSON.stringify(answer));
      expect.soft(isWhole, `${side}, while ${table} was held: ${JSON.stringify(answer)}`).toBe(true);
    }
  }
  await desk.check('everything is as it was');
});
