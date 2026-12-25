import { databaseClock, query, queryAs, readRows } from '../../support/database.js';
import { mappingOf, parseObjects } from '../../support/json.js';
import { orderLine, orderOf } from '../../support/purchases-api.js';
import { expect, test } from '../../support/purchases-system.js';
import { parseUtcTime } from '../../support/status-api.js';
import { AGREED_PRICE_RECORDED, amount, documentLine, documentOf, PURCHASE_ORDER_RECORDED, text } from '../../support/stock-api.js';
import { ANNA, OLGA, PETR } from '../../support/stock-system.js';

/** Who has agreed, ordered and received what. The database keeps the program from rewriting it. */
test.describe.configure({ mode: 'default', timeout: 60_000 });

const INSUFFICIENT_PRIVILEGE = /ERROR:\s+42501:/;
const OF_A_DOCUMENT = ['documentId', 'happenedAt'];

test('a price, an order and its receipt are written down with who, when and what', async ({ purchases, stock }) => {
  const { meat, eggs } = await purchases.goods();
  const [anna, petr, olga] = await Promise.all([stock.user(ANNA), stock.user(PETR), stock.user(OLGA)]);
  const [supplier, warehouse] = [purchases.supplier(), stock.newWarehouse()];

  const startedAt = databaseClock(stock.container);
  const ofMeat = await purchases.agree(supplier, meat, '350.5', { validFrom: '2026-01-15', validTo: '2099-12-31' }, olga);
  const ofEggs = await purchases.agree(supplier, eggs, '12', { validFrom: '2026-01-01' }, olga);
  const order = await purchases.order(orderOf(supplier, warehouse, [orderLine('30', ofEggs), orderLine('9.5', ofMeat)]), anna);
  const receipt = await purchases.receive({ ...documentOf(warehouse, [documentLine(meat, '9', '360')]), purchaseOrderId: order.id }, petr);
  const off = await purchases.receive(documentOf(warehouse, [documentLine(eggs, '10', '13')]), petr);
  const finishedAt = databaseClock(stock.container);

  const entries = (await stock.api.wholeAuditLog()).slice(0, 5);
  const [ofOff = {}, ofReceipt = {}, ofOrder = {}, ofSecondPrice = {}, ofPrice = {}] = entries;
  expect(ofPrice).toMatchObject({
    action: AGREED_PRICE_RECORDED,
    userName: OLGA,
    supplier: { name: supplier.name },
    item: { name: meat.name, unit: 'kg' },
    validFrom: '2026-01-15',
    validTo: '2099-12-31',
  });
  expect(amount(ofPrice, 'price')).toBe('350.5');
  expect(ofSecondPrice).toMatchObject({ item: { name: eggs.name, unit: 'piece' }, validFrom: '2026-01-01', validTo: null });

  expect(ofOrder).toMatchObject({ action: PURCHASE_ORDER_RECORDED, userName: ANNA, supplier: { name: supplier.name }, warehouseName: warehouse.name });
  const lines = parseObjects(JSON.stringify(ofOrder['lines'] ?? null)).map((line) => [text(line, 'name'), text(line, 'unit'), amount(line, 'quantity'), amount(line, 'price')]);
  expect(lines, 'with the agreed prices').toEqual([[eggs.name, 'piece', '30', '12'], [meat.name, 'kg', '9.5', '350.5']]);
  for (const entry of [ofPrice, ofOrder]) for (const field of OF_A_DOCUMENT) expect(entry, 'it is no document').not.toHaveProperty(field);

  expect(ofReceipt).toMatchObject({ action: 'goods_receipt_recorded', documentId: receipt.id, userName: PETR, purchase: { supplierName: supplier.name } });
  expect(ofOff).toMatchObject({ action: 'goods_receipt_recorded', documentId: off.id, purchase: null });

  const recorded = entries.map(({ at }) => parseUtcTime(at));
  expect(recorded, 'the newest first').toEqual(recorded.toSorted((one, other) => other - one));
  expect(Math.min(...recorded), 'by the clock of the database').toBeGreaterThanOrEqual(startedAt - 1);
  expect(Math.max(...recorded)).toBeLessThanOrEqual(finishedAt + 1);
});

test('an opening balance says nothing about agreements', async ({ purchases, stock }) => {
  const { meat } = await purchases.goods();
  await stock.record('stocktake', documentOf(stock.newWarehouse(), [documentLine(meat, '5', '340')]));

  const [entry] = await stock.api.wholeAuditLog();
  expect(entry).toMatchObject({ action: 'stocktake_recorded' });
  expect(entry).not.toHaveProperty('purchase');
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

function rightsOn(container: string, table: string): string {
  return query(
    container,
    `select string_agg(name, ' ' order by name) from unnest(array['SELECT', 'INSERT', 'DELETE', 'TRUNCATE', 'TRIGGER', 'REFERENCES']) as name
     where has_table_privilege('rms_app', '${table}', name)
     union all select 'UPDATE' where has_any_column_privilege('rms_app', '${table}', 'UPDATE')`,
  );
}

test('PostgreSQL lets the server read suppliers, and only read and add to prices and orders', async ({ kitchen, purchases, stock }) => {
  const { container } = stock;
  const { meat } = await purchases.goods();
  const deal = await purchases.deal([[meat, '10', '350']]);
  expect(rightsOn(container, 'rms.suppliers')).toBe('SELECT');
  expect(refusalOf(container, `insert into rms.suppliers (name) values ('Лишний')`)).toMatch(INSUFFICIENT_PRIVILEGE);

  // A receipt may have a table for its order. Whatever gets something with it can only be added to, or it is calculated.
  await deal.receive([[meat, '1', '360']], 3);
  const ofReceipt = await kitchen.tablesAddedTo(async () => {
    await deal.receive([[meat, '1', '360']], 2);
  });
  const tables = new Set(['rms.agreed_prices', 'rms.purchase_orders', 'rms.purchase_order_lines', ...ofReceipt.keys()]);
  tables.delete('rms.stock_states');
  const before = [...tables].map((table) => readRows(container, table));
  for (const table of tables) {
    expect.soft(rightsOn(container, table), table).toBe('INSERT SELECT');
    const column = query(container, `select quote_ident(attname) from pg_attribute where attrelid = '${table}'::regclass and attnum > 0 and not attisdropped limit 1`);
    for (const attempt of [`update ${table} set ${column} = ${column}`, `delete from ${table}`, `truncate ${table} cascade`, `drop table ${table} cascade`]) {
      expect.soft(refusalOf(container, attempt), attempt).toMatch(INSUFFICIENT_PRIVILEGE);
    }
  }
  expect([...tables].map((table) => readRows(container, table))).toEqual(before);
});

test('PostgreSQL knows that a price and an order are no documents', async ({ purchases, stock }) => {
  await purchases.receive(documentOf(stock.newWarehouse(), [documentLine((await purchases.goods()).meat, '1', '1')]));
  for (const action of [AGREED_PRICE_RECORDED, PURCHASE_ORDER_RECORDED]) {
    const add = (document: string) =>
      `insert into rms.audit_log (user_id, action, document_id, content) select user_id, '${action}', ${document}, content from rms.audit_log where document_id is not null limit 1`;
    expect(refusalOf(stock.container, add('document_id')), `${action} with a document`).toMatch(/violates check constraint/);
    expect(refusalOf(stock.container, add('null')), `${action} without one`).toBe('PostgreSQL has allowed it');
    expect(refusalOf(stock.container, add('null').replace('select user_id', 'select null::uuid')), 'without a person').toMatch(/violates check constraint/);
  }
  expect(mappingOf((await stock.api.wholeAuditLog())[0])['action'], 'nothing of it has stayed').toBe('goods_receipt_recorded');
});
