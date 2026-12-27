import { query, queryAs, readRows } from '../../support/database.js';
import { reviewOf } from '../../support/shortages-api.js';
import { expect, type Shelf, test } from '../../support/shortages-system.js';
import { parseUtcTime } from '../../support/status-api.js';
import { SHORTAGE_REVIEWED } from '../../support/stock-api.js';
import { ANNA, OLGA } from '../../support/stock-system.js';

/** Who has said that nothing more is to be done, when, and about what. Nobody can take it back or rewrite it. */
test.describe.configure({ mode: 'default', timeout: 90_000 });

const INSUFFICIENT_PRIVILEGE = /42501/;
const TABLES = ['rms.shortage_reviews', 'rms.shortage_review_lines'] as const;

async function twoMissing(shelf: Shelf) {
  const { shop } = shelf;
  const [oil, eggs] = [await shop.goods('l'), await shop.goods('piece')];
  await shop.open([[oil, '10', '100'], [eggs, '30', '12.5']], 300);
  await shelf.count([[oil, '9.5'], [eggs, '26']], 60);
  return { oil, eggs };
}

test('the journal tells who, when, and everything about each shortage, in one entry', async ({ shelf, stock }) => {
  const { oil, eggs } = await twoMissing(shelf);
  const before = Date.now();
  await shelf.review(undefined, await stock.user(OLGA));
  const entries = await shelf.api.entriesAbout(oil, eggs);
  expect(entries).toHaveLength(1);
  const [entry] = entries;
  expect(entry).toMatchObject({ action: SHORTAGE_REVIEWED, userName: OLGA });
  expect(Math.abs(parseUtcTime(entry?.['at']) - before), 'by the clock of the database').toBeLessThan(60_000);
  const place = { warehouseName: shelf.shop.warehouse.name, countedAt: shelf.shop.iso(60) };
  const lines = entry?.['lines'];
  if (!Array.isArray(lines)) throw new Error('An entry has lines');
  expect(lines).toHaveLength(2);
  expect(lines).toEqual(expect.arrayContaining([
    expect.objectContaining({ stockItemId: oil.id, name: oil.name, unit: 'l', quantity: '0.5', cost: '50', ...place }),
    expect.objectContaining({ stockItemId: eggs.id, name: eggs.name, unit: 'piece', quantity: '4', cost: '50', ...place }),
  ]));
  for (const field of ['documentId', 'warehouseName', 'happenedAt']) expect(entry, 'it is no document of the stock').not.toHaveProperty(field);
  expect((await stock.api.wholeAuditLog())[0]?.['id'], 'the newest first').toBe(entry?.['id']);
});

test('later documents and names change nothing in the entry', async ({ shelf, stock }) => {
  const { oil } = await twoMissing(shelf);
  await shelf.review([oil]);
  const before = await shelf.api.entriesAbout(oil);
  await shelf.shop.receive([[oil, '3', '500']], 200);
  try {
    query(stock.container, `update rms.stock_items set name = '${oil.name} новое' where id = '${oil.id}'`);
    expect(await shelf.api.entriesAbout(oil)).toEqual(before);
  } finally {
    query(stock.container, `update rms.stock_items set name = '${oil.name}' where id = '${oil.id}'`);
  }
});

test('a review and its entry are recorded together or not at all', async ({ shelf, stock }) => {
  const { oil } = await twoMissing(shelf);
  const user = await stock.user(ANNA);
  const open = shelf.open();
  const body = reviewOf(open);
  const recorded = () => TABLES.map((table) => query(stock.container, `select count(*) from ${table} where ${table === 'rms.shortage_reviews' ? 'id' : 'review_id'} = '${body.id}'`));
  try {
    query(
      stock.container,
      `create schema scenario_review; create function scenario_review.refuse() returns trigger language plpgsql as
       $$ begin if new.action = '${SHORTAGE_REVIEWED}' then raise exception 'the journal of the scenario is closed'; end if; return new; end $$;
       create trigger scenario_review before insert on rms.audit_log for each row execute function scenario_review.refuse()`,
    );
    expect((await shelf.api.send(body, user)).status).toBeGreaterThanOrEqual(500);
    expect(recorded()).toEqual(['0', '0']);
    await shelf.check('both are still open');
  } finally {
    query(stock.container, 'drop schema if exists scenario_review cascade');
  }
  expect((await shelf.api.send(body, user)).status).toBe(201);
  expect(recorded()).toEqual(['1', '2']);
  shelf.rememberReview(open, user.name);
  await shelf.expectNothing('now they are reviewed');
  expect(await shelf.api.entriesAbout(oil)).toHaveLength(1);
});

test('PostgreSQL lets the server only read and add reviews, and it does so as rms_app', async ({ shelf, stock }) => {
  await twoMissing(shelf);
  const { id } = await shelf.review();
  const { container } = stock;
  const refusalOf = (sql: string): string => {
    try {
      // Rolled back in any case: what PostgreSQL allows by mistake must not disturb the other scenarios.
      queryAs('rms_app', container, `begin; ${sql}; rollback`);
      return 'PostgreSQL has allowed it';
    } catch (error) {
      return String(error);
    }
  };
  for (const table of TABLES) {
    const granted = query(
      container,
      `select string_agg(name, ' ' order by name) from unnest(array['SELECT', 'INSERT', 'DELETE', 'TRUNCATE', 'TRIGGER', 'REFERENCES']) as name where has_table_privilege('rms_app', '${table}', name)
       union all select 'UPDATE' where has_any_column_privilege('rms_app', '${table}', 'UPDATE')`,
    );
    expect.soft(granted, table).toBe('INSERT SELECT');
    expect.soft(refusalOf(`delete from ${table}`), table).toMatch(INSUFFICIENT_PRIVILEGE);
  }
  expect(refusalOf(`update rms.shortage_reviews set author_id = author_id where id = '${id}'`)).toMatch(INSUFFICIENT_PRIVILEGE);
  expect(refusalOf(`update rms.shortage_review_lines set quantity_difference = 0 where review_id = '${id}'`)).toMatch(INSUFFICIENT_PRIVILEGE);
});

test('the tables say who has reviewed what, and how large it was', async ({ shelf, stock }) => {
  const { oil } = await twoMissing(shelf);
  const olga = await stock.user(OLGA);
  const { id } = await shelf.review([oil], olga);
  const [review] = readRows(stock.container, 'rms.shortage_reviews').filter((row) => row['id'] === id);
  expect(review).toMatchObject({ id, author_id: olga.id });
  expect(Math.abs(Date.parse(String(review?.['recorded_at'])) - Date.now())).toBeLessThan(60_000);
  const lines = readRows(stock.container, 'rms.shortage_review_lines').filter((row) => row['review_id'] === id);
  expect(lines.map((row) => [row['line_number'], Number(row['quantity_difference'])])).toEqual([[1, -0.5]]);
});

test('PostgreSQL knows that an entry about a review belongs to no document', async ({ shelf, stock }) => {
  await twoMissing(shelf);
  await shelf.review();
  const insert = `insert into rms.audit_log (user_id, action, document_id, content) select user_id, '${SHORTAGE_REVIEWED}', document_id, content from rms.audit_log where document_id is not null limit 1`;
  let answer = 'PostgreSQL has allowed it';
  try {
    query(stock.container, `begin; ${insert}; rollback`);
  } catch (error) {
    answer = String(error);
  }
  expect(answer).toMatch(/violates check constraint/);
});
