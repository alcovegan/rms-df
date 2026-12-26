import { databaseClock, query, queryAs } from '../../support/database.js';
import { mappingOf, parseObjects } from '../../support/json.js';
import { take } from '../../support/kitchen-api.js';
import { parseUtcTime } from '../../support/status-api.js';
import { amount, STOCK_COUNT_RECORDED, text } from '../../support/stock-api.js';
import { counted, countOf, readDifference } from '../../support/stock-counts-api.js';
import { expect, test } from '../../support/stock-counts-system.js';
import { ANNA, PETR } from '../../support/stock-system.js';

/** Who has counted, when, where, and what was found then. The database keeps the program from rewriting it. */
test.describe.configure({ mode: 'default', timeout: 60_000 });

const INSUFFICIENT_PRIVILEGE = /ERROR:\s+42501:/;

test('a count is written down with who, when, where, and what it has found', async ({ counts, shop, stock }) => {
  const [oil, eggs, salt] = [await shop.goods('l'), await shop.goods('piece'), await shop.goods()];
  const delivery = await shop.receive([[oil, '3', '250.5'], [eggs, '30', '12'], [salt, '1', '20']], 200);
  const body = countOf(shop.warehouse, [counted(salt, '1'), counted(oil, '2'), counted(eggs, '31')], { happenedAt: shop.iso(60) });

  const startedAt = databaseClock(stock.container);
  expect((await counts.send(body, await stock.user(PETR))).status).toBe(201);
  const finishedAt = databaseClock(stock.container);
  shop.rememberCount(body);

  const entry = mappingOf((await stock.api.wholeAuditLog())[0]);
  expect(entry).toMatchObject({ action: STOCK_COUNT_RECORDED, documentId: body.id, userName: PETR, warehouseName: shop.warehouse.name });
  expect(parseUtcTime(text(entry, 'happenedAt'))).toBe(Date.parse(body.happenedAt));
  expect(parseUtcTime(text(entry, 'at')), 'by the clock of the database').toBeGreaterThanOrEqual(startedAt - 1);
  expect(parseUtcTime(text(entry, 'at'))).toBeLessThanOrEqual(finishedAt + 1);
  const linesOf = (source: typeof entry) => parseObjects(JSON.stringify(source['lines'] ?? null));
  expect(linesOf(entry).map((line) => ({ name: text(line, 'name'), unit: text(line, 'unit'), quantity: amount(line, 'quantity'), ...readDifference(line) }))).toEqual([
    { name: salt.name, unit: 'kg', quantity: '1', bookQuantity: '1', quantityDifference: '0', costDifference: '0' },
    { name: oil.name, unit: 'l', quantity: '2', bookQuantity: '3', quantityDifference: '-1', costDifference: '-250.5' },
    { name: eggs.name, unit: 'piece', quantity: '31', bookQuantity: '30', quantityDifference: '1', costDifference: '12' },
  ]);
  for (const line of linesOf(entry)) expect(line, 'nobody has written a price').not.toHaveProperty('price');

  // What comes later changes the figures of the count, and never what was written down about it.
  await shop.correct('goods_receipt', delivery, { 1: '300' });
  await shop.receive([[oil, '1', '100']], 100);
  await shop.check('after two changes');
  const same = (await stock.api.wholeAuditLog()).filter(({ documentId, action }) => documentId === body.id && action === STOCK_COUNT_RECORDED);
  expect(same).toEqual([entry]);
});

test('a sale that arrives after the count writes nothing into the journal', async ({ shop, stock }) => {
  const oil = await shop.goods('l');
  const dish = await shop.dish([take(oil, '1')]);
  await shop.receive([[oil, '5', '100']], 200);
  await shop.count([[oil, '3']], 60, await stock.user(ANNA));
  const before = await stock.api.wholeAuditLog();

  await shop.sell(shop.shift([shop.receipt(100, shop.line(dish, '2'))]));
  await shop.check('nothing is missing any more');

  expect(await stock.api.wholeAuditLog()).toEqual(before);
});

function refusalOf(container: string, sql: string): string {
  try {
    // Rolled back in any case: what PostgreSQL allows by mistake must not disturb the other scenarios.
    queryAs('rms_app', container, `begin; ${sql}; rollback`);
    return 'PostgreSQL has allowed it';
  } catch (error) {
    return String(error);
  }
}

test('PostgreSQL keeps what was counted, and only the calculated differences may be made again', async ({ shop, stock }) => {
  const { container } = stock;
  const oil = await shop.goods('l');
  await shop.receive([[oil, '5', '100']], 200);
  await shop.count([[oil, '3']], 60);
  const isOfCount = "(select v.id from rms.document_versions v join rms.documents d on d.id = v.document_id where d.kind = 'stock_count')";

  for (const attempt of [
    `update rms.document_lines set quantity = 5 where document_version_id in ${isOfCount}`,
    `delete from rms.document_lines where document_version_id in ${isOfCount}`,
    "delete from rms.documents where kind = 'stock_count'",
    `update rms.audit_log set content = '{}' where action = '${STOCK_COUNT_RECORDED}'`,
    `delete from rms.audit_log where action = '${STOCK_COUNT_RECORDED}'`,
  ]) {
    expect.soft(refusalOf(container, attempt), attempt).toMatch(INSUFFICIENT_PRIVILEGE);
  }
  expect(refusalOf(container, 'delete from rms.stock_count_differences'), 'they are calculated').toBe('PostgreSQL has allowed it');
  await shop.check('everything is as it was');
});

test('PostgreSQL knows that an entry about a count belongs to a document', async ({ shop, stock }) => {
  const { container } = stock;
  const oil = await shop.goods('l');
  await shop.receive([[oil, '5', '100']], 200);
  await shop.count([[oil, '3']], 60);
  const insert = `insert into rms.audit_log (user_id, action, document_id, content) select user_id, action, null, content from rms.audit_log where action = '${STOCK_COUNT_RECORDED}' limit 1`;
  let answer = 'PostgreSQL has allowed it';
  try {
    query(container, `begin; ${insert}; rollback`);
  } catch (error) {
    answer = String(error);
  }
  expect(answer).toMatch(/violates check constraint/);
});
