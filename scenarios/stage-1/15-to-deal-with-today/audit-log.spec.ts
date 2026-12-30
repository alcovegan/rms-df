import { query, queryAs } from '../../support/database.js';
import { parseUtcTime } from '../../support/status-api.js';
import { PRICE_RISE_REVIEWED } from '../../support/stock-api.js';
import { ANNA, OLGA } from '../../support/stock-system.js';
import { riseReviewOf } from '../../support/to-deal-with-api.js';
import { expect, test } from '../../support/to-deal-with-system.js';

/** Who has looked at which price, and when. Nobody can take it back or rewrite it. */
test.describe.configure({ mode: 'default', timeout: 90_000 });

const INSUFFICIENT_PRIVILEGE = /42501/;
const TABLES = ['rms.price_rise_reviews', 'rms.price_rise_review_lines'] as const;

test('the journal tells who, when, where, from which price to which and how much it has cost, in one entry', async ({ desk, stock }) => {
  const [oil, eggs] = [await desk.item(['100', '120.5'], '10', 'l'), await desk.item(['10', '12'], '30', 'piece')];
  const before = Date.now();
  await desk.review(undefined, await stock.user(OLGA));
  const entries = await desk.api.entriesAbout(oil, eggs);
  expect(entries).toHaveLength(1);
  const [entry] = entries;
  expect(entry).toMatchObject({ action: PRICE_RISE_REVIEWED, userName: OLGA });
  expect(Math.abs(parseUtcTime(entry?.['at']) - before), 'by the clock of the database').toBeLessThan(60_000);
  const lines = entry?.['lines'];
  if (!Array.isArray(lines)) throw new Error('An entry has lines');
  const numbers = lines.map((line: Record<string, unknown>) => ({ ...line, earlierPrice: Number(line['earlierPrice']), price: Number(line['price']), extraCost: Number(line['extraCost']) }));
  const warehouseName = desk.shop.warehouse.name;
  expect(numbers).toHaveLength(2);
  expect(numbers).toEqual(expect.arrayContaining([
    expect.objectContaining({ stockItemId: oil.id, name: oil.name, unit: 'l', warehouseName, earlierPrice: 100, price: 120.5, extraCost: 205 }),
    expect.objectContaining({ stockItemId: eggs.id, name: eggs.name, unit: 'piece', warehouseName, earlierPrice: 10, price: 12, extraCost: 60 }),
  ]));
  for (const field of ['documentId', 'warehouseName', 'happenedAt']) expect(entry, 'it is no document of the stock').not.toHaveProperty(field);
  expect((await stock.api.wholeAuditLog())[0]?.['id'], 'the newest first').toBe(entry?.['id']);
});

test('later receipts, corrections and names change nothing in the entry', async ({ desk, stock }) => {
  const { shop } = desk;
  const oil = await shop.goods('l');
  await shop.receive([[oil, '10', '100']], 120);
  const last = await shop.receive([[oil, '10', '120']], 60);
  await desk.review([oil]);
  const before = await desk.api.entriesAbout(oil);
  await shop.correct('goods_receipt', last, { 1: '500' });
  try {
    query(stock.container, `update rms.stock_items set name = '${oil.name} новое' where id = '${oil.id}'`);
    expect(await desk.api.entriesAbout(oil)).toEqual(before);
  } finally {
    query(stock.container, `update rms.stock_items set name = '${oil.name}' where id = '${oil.id}'`);
  }
});

test('a review and its entry are recorded together or not at all', async ({ desk, stock }) => {
  const oil = await desk.item(['100', '120'], '10', 'l');
  const user = await stock.user(ANNA);
  const { priceRises } = await desk.shown();
  const body = riseReviewOf(priceRises);
  const recorded = () => TABLES.map((table) => query(stock.container, `select count(*) from ${table} where ${table === 'rms.price_rise_reviews' ? 'id' : 'review_id'} = '${body.id}'`));
  try {
    query(
      stock.container,
      `create schema scenario_rise; create function scenario_rise.refuse() returns trigger language plpgsql as
       $$ begin if new.action = '${PRICE_RISE_REVIEWED}' then raise exception 'the journal of the scenario is closed'; end if; return new; end $$;
       create trigger scenario_rise before insert on rms.audit_log for each row execute function scenario_rise.refuse()`,
    );
    expect((await desk.api.send(body, user)).status).toBeGreaterThanOrEqual(500);
    expect(recorded()).toEqual(['0', '0']);
    await desk.check('still open');
  } finally {
    query(stock.container, 'drop schema if exists scenario_rise cascade');
  }
  expect((await desk.api.send(body, user)).status).toBe(201);
  expect(recorded()).toEqual(['1', '1']);
  desk.rememberReview(priceRises);
  await desk.expectNothing('now it is reviewed');
  expect(await desk.api.entriesAbout(oil)).toHaveLength(1);
});

test('PostgreSQL lets the server only read and add reviews', async ({ desk, stock }) => {
  await desk.item(['100', '120']);
  const { id } = await desk.review();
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
  expect(refusalOf(`update rms.price_rise_reviews set author_id = author_id where id = '${id}'`)).toMatch(INSUFFICIENT_PRIVILEGE);
  expect(refusalOf(`update rms.price_rise_review_lines set price = 0 where review_id = '${id}'`)).toMatch(INSUFFICIENT_PRIVILEGE);
});

test('PostgreSQL knows that an entry about a review belongs to no document', async ({ desk, stock }) => {
  await desk.item(['100', '120']);
  await desk.review();
  const insert = `insert into rms.audit_log (user_id, action, document_id, content) select user_id, '${PRICE_RISE_REVIEWED}', document_id, content from rms.audit_log where document_id is not null limit 1`;
  let answer = 'PostgreSQL has allowed it';
  try {
    query(stock.container, `begin; ${insert}; rollback`);
  } catch (error) {
    answer = String(error);
  }
  expect(answer).toMatch(/violates check constraint/);
});
