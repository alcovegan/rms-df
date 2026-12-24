import { changedTables, countRows, databaseClock, query, queryAs, readRows, rolesOfServer } from '../../support/database.js';
import { parseUtcTime } from '../../support/status-api.js';
import { documentLine, documentOf, minutesAgo } from '../../support/stock-api.js';
import { ANNA, CREAM, EGG, expect, PETR, type StockSystem, test } from '../../support/stock-system.js';
import { line, plainAmount, receipt, trainingShift } from '../../support/training-shifts.js';

/** Who, when and what. The database itself keeps the program from rewriting it. */
test.describe.configure({ mode: 'default', timeout: 90_000 });

const SHOWN_ENTRIES = 100;
const INSUFFICIENT_PRIVILEGE = /ERROR:\s+42501:/;
/** The code of `raise` in PL/pgSQL. */
const RAISED = /ERROR:\s+P0001:/;

test('an entry says who recorded what, where and when, and the last recorded one stands first', async ({ stock }) => {
  const [chicken, cream, egg] = await Promise.all([stock.item(), stock.item(CREAM), stock.item(EGG)]);
  const [anna, petr] = await Promise.all([stock.user(ANNA), stock.user(PETR)]);
  const warehouse = stock.newWarehouse();
  const opening = documentOf(warehouse, [documentLine(chicken, '5', '340')], { happenedAt: minutesAgo(30) });
  // One item twice and not in the order of names: the entry repeats the document and not its result.
  const lines = [documentLine(egg, '30', '12.5'), documentLine(chicken, '4.5', '360'), documentLine(chicken, '5', '362.5')];
  const receipt = documentOf(warehouse, lines, { happenedAt: minutesAgo(20) });
  // It is recorded last, but it happened before the two others.
  const late = documentOf(warehouse, [documentLine(cream, '1.25', '250')], { happenedAt: minutesAgo(40) });

  const startedAt = databaseClock(stock.container);
  await stock.record('stocktake', opening, anna);
  await stock.record('goods_receipt', receipt, petr);
  await stock.record('goods_receipt', late, anna);
  const finishedAt = databaseClock(stock.container);

  const entries = (await stock.api.auditLog()).slice(0, 3);
  const place = { warehouseName: warehouse.name };
  expect(entries).toMatchObject([
    {
      ...place,
      userName: ANNA,
      action: 'goods_receipt_recorded',
      documentId: late.id,
      lines: [{ name: cream.name, unit: 'l', quantity: '1.25', price: '250' }],
    },
    {
      ...place,
      userName: PETR,
      action: 'goods_receipt_recorded',
      documentId: receipt.id,
      lines: [
        { name: egg.name, unit: 'piece', quantity: '30', price: '12.5' },
        { name: chicken.name, unit: 'kg', quantity: '4.5', price: '360' },
        { name: chicken.name, unit: 'kg', quantity: '5', price: '362.5' },
      ],
    },
    {
      ...place,
      userName: ANNA,
      action: 'stocktake_recorded',
      documentId: opening.id,
      lines: [{ name: chicken.name, unit: 'kg', quantity: '5', price: '340' }],
    },
  ]);
  expect(entries.map(({ happenedAt }) => parseUtcTime(happenedAt))).toEqual(
    [late, receipt, opening].map(({ happenedAt }) => Date.parse(happenedAt)),
  );
  // The clock of the server is three hours off, so a time from there would not fit in.
  const recorded = entries.map(({ at }) => parseUtcTime(at));
  expect(recorded).toEqual(recorded.toSorted((one, other) => other - one));
  expect(Math.min(...recorded)).toBeGreaterThanOrEqual(startedAt - 1);
  expect(Math.max(...recorded)).toBeLessThanOrEqual(finishedAt + 1);
  expect(new Set(entries.map(({ id }) => id)).size).toBe(entries.length);
});

test('the log shows the last hundred entries', async ({ stock }) => {
  const [chicken, user] = await Promise.all([stock.item(), stock.user()]);
  const warehouse = stock.newWarehouse();
  const receipts = Array.from({ length: SHOWN_ENTRIES + 1 }, () => documentOf(warehouse, [documentLine(chicken, '1', '1')]));
  for (const body of receipts) await stock.record('goods_receipt', body, user);

  const shown = (await stock.api.auditLog()).map(({ documentId }) => documentId);

  expect(shown).toEqual(receipts.map(({ id }) => id).slice(1).toReversed());
});

test('the server works under the role `rms_app`, which owns nothing and can become nobody else', async ({ stock }) => {
  await stock.api.stockItems();

  expect(rolesOfServer(stock.container), 'the API, the exchange with the till and the queue').toEqual(['rms_app']);
  const rights = query(
    stock.container,
    `select rolsuper, rolcreaterole, rolbypassrls, rolreplication,
       exists (select from pg_auth_members where member = r.oid),
       exists (select from pg_class c join pg_namespace n on n.oid = c.relnamespace where c.relowner = r.oid and n.nspname not in ('pgboss', 'pg_toast')),
       exists (select from pg_namespace where nspowner = r.oid and nspname <> 'pgboss'),
       exists (select from pg_database where datdba = r.oid)
     from pg_roles r where rolname = 'rms_app'`,
  );
  expect(rights.split('|'), 'no special attribute, no membership, no table, schema or database').toEqual(Array(8).fill('f'));
});

/** Tables that get something with every document: the document, its version, its lines and the audit log. */
async function tablesOfRecords(stock: StockSystem): Promise<string[]> {
  const [chicken, user] = await Promise.all([stock.item(), stock.user()]);
  const warehouse = stock.newWarehouse();
  const next = () => documentOf(warehouse, [documentLine(chicken, '1', '360')]);
  // The first one also creates the calculated balance, and that one may be changed.
  await stock.record('goods_receipt', next(), user);
  const before = countRows(stock.container);
  await stock.record('goods_receipt', next(), user);
  return changedTables(before, countRows(stock.container));
}

function refusalOf(stock: StockSystem, sql: string): string {
  try {
    queryAs('rms_app', stock.container, sql);
    return 'PostgreSQL has allowed it';
  } catch (error) {
    return String(error);
  }
}

test('PostgreSQL itself lets the server only read and add to the log and the documents, whatever it tries', async ({
  stock,
}) => {
  const { container } = stock;
  const tables = await tablesOfRecords(stock);
  expect(tables.filter((table) => table.endsWith('.audit_log'))).toHaveLength(1);
  expect(tables.length, 'the log and at least the documents').toBeGreaterThanOrEqual(2);
  const owner = query(container, 'select current_user');
  const before = tables.map((table) => readRows(container, table));

  for (const table of tables) {
    const granted = query(
      container,
      `select string_agg(name, ' ' order by name) from unnest(array['SELECT', 'INSERT', 'DELETE', 'TRUNCATE', 'TRIGGER']) as name
       where has_table_privilege('rms_app', '${table}', name)
       union all select 'UPDATE' where has_any_column_privilege('rms_app', '${table}', 'UPDATE')`,
    );
    expect.soft(granted, `rights on ${table}`).toBe('INSERT SELECT');

    const column = query(
      container,
      `select quote_ident(attname) from pg_attribute where attrelid = '${table}'::regclass and attnum > 0 and not attisdropped limit 1`,
    );
    const change = `update ${table} set ${column} = ${column}`;
    const attempts = [
      change,
      `delete from ${table}`,
      `truncate ${table} cascade`,
      `drop table ${table} cascade`,
      `alter table ${table} disable trigger all; ${change}`,
      `alter table ${table} owner to rms_app; ${change}`,
      `grant all on ${table} to rms_app; ${change}`,
      `create or replace rule scenario as on insert to ${table} do instead nothing`,
      `set session_replication_role = replica; ${change}`,
      `set role ${owner}; ${change}`,
      `set session authorization ${owner}; ${change}`,
      `grant ${owner} to rms_app; ${change}`,
      `alter role rms_app superuser; ${change}`,
    ];
    for (const attempt of attempts) {
      // Rolled back in any case: what PostgreSQL allows by mistake must not disturb the other scenarios.
      expect.soft(refusalOf(stock, `begin; ${attempt}; rollback`), attempt).toMatch(INSUFFICIENT_PRIVILEGE);
    }
  }
  for (const [index, table] of tables.entries()) {
    expect(readRows(container, table), `${table} is as it was`).toEqual(before[index]);
  }
});

test('nothing disappears from the log or the documents together with something they refer to', async ({ stock }) => {
  const { container } = stock;
  const tables = await tablesOfRecords(stock);
  const others = [...countRows(container).keys()].filter((table) => table.startsWith('rms.') && !tables.includes(table));
  const total = `select ${tables.map((table) => `(select count(*) from ${table})`).join(' + ')}`;
  const before = query(container, total);

  for (const table of others) {
    for (const removal of [`delete from ${table}`, `truncate ${table} cascade`]) {
      const result = refusalOf(stock, `begin; ${removal}; do $$ begin if (${total}) <> ${before} then raise 'something has disappeared'; end if; end $$; rollback`);
      expect.soft(result, removal).not.toMatch(RAISED);
    }
  }
});

test('the exchange with the till and the queue go on under the new role', async ({ stock }) => {
  const { till, shifts } = stock;
  const shift = trainingShift({ receipts: [receipt(1, line('Борщ', '450.5'))] });
  await till.putShifts(shift);
  const loaded = await shifts.waitForShift(shift.number);
  expect(plainAmount(loaded.total)).toBe('450.5');

  // A correction writes a new version of a closed shift.
  await till.putShifts({ ...shift, receipts: [...shift.receipts, receipt(2, line('Пицца', '1050'))] });
  const corrected = await shifts.waitForShift(shift.number, 'is corrected', ({ receiptCount }) => receiptCount === 2);
  expect(plainAmount(corrected.total)).toBe('1500.5');
  expect(corrected.id).toBe(loaded.id);
  await shifts.waitForState('ok');

  expect(rolesOfServer(stock.container)).toEqual(['rms_app']);
  expect(stock.system.output).not.toMatch(/permission denied|42501|the queue reported an error/i);
});
