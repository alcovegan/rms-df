import { query, queryInBackground } from '../../support/database.js';
import { expect, hours, Shelf, test } from '../../support/shortages-system.js';
import { OLGA, PETR } from '../../support/stock-system.js';
import { waitFor } from '../../support/waiting.js';

/**
 * Everything of one answer belongs to one moment, as in ticket 10: the scenario holds one table after the other for half
 * a second and then changes names, quantities, the first moment and the review in one transaction.
 */
test.describe.configure({ mode: 'default', timeout: 180_000 });

const HELD_SECONDS = 0.6;
const TABLES = ['warehouses', 'venues', 'stock_items', 'users', 'documents', 'document_versions', 'document_lines', 'stock_count_differences', 'shortage_reviews', 'shortage_review_lines'] as const;

test('while names, differences and a review change, every answer is from before or from after, never a mixture', async ({ stock, trade, venue }) => {
  const shop = venue.shop();
  const shelf = new Shelf(shop);
  const [oil, salt] = [await shop.goods('l'), await shop.goods()];
  const opening = await shop.open([[oil, '10', '100'], [salt, '10', '10']], hours(40));
  const count = await shelf.count([[oil, '8'], [salt, '7']], hours(20), await stock.user(PETR));
  const { id: review } = await shelf.review([salt], await stock.user(OLGA));
  await shelf.check('at first');
  const { container } = trade;
  const { warehouse } = shop;
  // The review of the salt follows its quantity, so the salt is open only in a mixture. Everything is taken back in the end.
  const change = (word: string, more: number): string => `
    update rms.warehouses set name = '${warehouse.name}${word}' where id = '${warehouse.id}';
    update rms.venues set name = '${venue.name}${word}' where id = '${venue.id}';
    update rms.stock_items set name = '${oil.name}${word}' where id = '${oil.id}';
    update rms.stock_items set name = '${salt.name}${word}' where id = '${salt.id}';
    update rms.document_versions set happened_at = happened_at - interval '${more} minutes' where document_id = '${opening}';
    update rms.shortage_review_lines set quantity_difference = quantity_difference - ${more} where review_id = '${review}';
    update rms.stock_count_differences set quantity_difference = quantity_difference - ${more}, cost_difference = cost_difference - ${more} where document_id = '${count}';`;
  const [there, back] = [change(' сегодня', 1), change('', -1)];

  const read = () => shelf.api.of(warehouse);
  const before = await read();
  query(container, `begin; ${there} commit`);
  const after = await read();
  query(container, `begin; ${back} commit`);
  expect(await read(), 'there and back').toEqual(before);
  for (const [side, quantity] of [[before, '2'], [after, '3']] as const) expect(side?.items.map((item) => [item.stockItemId, item.quantity])).toEqual([[oil.id, quantity]]);
  expect(after?.items[0]?.since, 'the first document too').not.toEqual(before?.items[0]?.since);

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
  await shelf.check('everything is as it was');
});
