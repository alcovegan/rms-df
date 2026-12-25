import { databaseClock, query, queryAs, readRows } from '../../support/database.js';
import { mappingOf } from '../../support/json.js';
import { cookingOf, correctionOf, readMade, recipeOf, take } from '../../support/kitchen-api.js';
import { answerText, expect, type Kitchen, test } from '../../support/kitchen-system.js';
import { parseUtcTime } from '../../support/status-api.js';
import { amount, documentLine, documentOf, minutesAgo, text } from '../../support/stock-api.js';
import { ANNA, OLGA, PETR } from '../../support/stock-system.js';

/** Who, when and what, also for recipes, cookings and corrections. The database keeps the program from rewriting it. */
test.describe.configure({ mode: 'default', timeout: 90_000 });

const INSUFFICIENT_PRIVILEGE = /ERROR:\s+42501:/;

/** The lines of an entry with all of their amounts, whatever other fields there are. */
function linesOf(entry: Readonly<Record<string, unknown>>): unknown[] {
  const lines = entry['lines'];
  if (!Array.isArray(lines)) throw new Error(`There are no lines in ${JSON.stringify(entry)}`);
  return lines.map((line: unknown) => {
    const source = mappingOf(line);
    const amounts = ['quantity', 'price', 'previousPrice'].filter((name) => name in source).map((name) => [name, amount(source, name)] as const);
    return { name: text(source, 'name'), unit: text(source, 'unit'), ...Object.fromEntries(amounts) };
  });
}

test('a recipe, a cooking and a corrected price are written down with who, when and what', async ({ kitchen, stock }) => {
  const [oil, eggs, sauce] = await Promise.all([kitchen.goods('l'), kitchen.goods('piece'), kitchen.preparation()]);
  const [anna, petr, olga] = await Promise.all([stock.user(ANNA), stock.user(PETR), stock.user(OLGA)]);
  const warehouse = stock.newWarehouse();
  const receiptLines = [documentLine(oil, '5', '250'), documentLine(eggs, '30', '12'), documentLine(oil, '1', '260')];
  const receipt = documentOf(warehouse, receiptLines, { happenedAt: minutesAgo(30) });
  await stock.record('goods_receipt', receipt, anna);

  const startedAt = databaseClock(stock.container);
  const recipe = recipeOf(sauce, '3', [take(eggs, '10'), take(oil, '2')], { validFrom: '2026-01-15' });
  await kitchen.record(recipe, olga);
  const cooking = cookingOf(warehouse, recipe, '1', { happenedAt: minutesAgo(10) });
  expect((await kitchen.api.sendCooking(cooking, petr)).status).toBe(201);
  const correction = correctionOf(1, { 1: '250', 3: '270.5' });
  const corrected = await kitchen.api.sendCorrection('goods_receipt', receipt.id, correction, olga);
  expect(corrected.status, answerText(corrected)).toBe(201);
  const finishedAt = databaseClock(stock.container);

  const entries = await stock.api.wholeAuditLog();
  const [ofPrice = {}, ofCooking = {}, ofRecipe = {}, ofReceipt = {}] = entries;
  const about = { warehouseName: warehouse.name };
  expect(ofPrice).toMatchObject({ ...about, action: 'price_corrected', documentId: receipt.id, userName: OLGA });
  expect(Date.parse(text(ofPrice, 'happenedAt'))).toBe(Date.parse(receipt.happenedAt));
  expect(linesOf(ofPrice), 'only what has changed').toEqual([{ name: oil.name, unit: 'l', quantity: '1', price: '270.5', previousPrice: '260' }]);

  expect(ofCooking).toMatchObject({ ...about, action: 'cooking_recorded', documentId: cooking.id, userName: PETR });
  expect(Date.parse(text(ofCooking, 'happenedAt'))).toBe(Date.parse(cooking.happenedAt));
  expect(readMade(ofCooking)).toEqual({ name: sauce.name, unit: 'kg', quantity: '1' });
  expect(linesOf(ofCooking), 'what has been taken, without any price').toHaveLength(2);
  expect(linesOf(ofCooking)).toEqual(
    expect.arrayContaining([
      { name: eggs.name, unit: 'piece', quantity: '3.3333333333' },
      { name: oil.name, unit: 'l', quantity: '0.6666666666' },
    ]),
  );

  expect(ofRecipe).toMatchObject({ action: 'recipe_recorded', userName: OLGA, validFrom: '2026-01-15' });
  for (const field of ['documentId', 'happenedAt', 'warehouseName']) expect(ofRecipe, 'a recipe is not a document').not.toHaveProperty(field);
  expect(readMade(ofRecipe)).toEqual({ name: sauce.name, unit: 'kg', quantity: '3' });
  expect(linesOf(ofRecipe)).toHaveLength(2);
  expect(linesOf(ofRecipe)).toEqual(
    expect.arrayContaining([
      { name: eggs.name, unit: 'piece', quantity: '10' },
      { name: oil.name, unit: 'l', quantity: '2' },
    ]),
  );

  // The entry of the receipt still has the first price, and it has no fields of the new ones.
  expect(ofReceipt).toMatchObject({ ...about, action: 'goods_receipt_recorded', documentId: receipt.id, userName: ANNA });
  expect(linesOf(ofReceipt)).toEqual([
    { name: oil.name, unit: 'l', quantity: '5', price: '250' },
    { name: eggs.name, unit: 'piece', quantity: '30', price: '12' },
    { name: oil.name, unit: 'l', quantity: '1', price: '260' },
  ]);
  for (const field of ['preparation', 'validFrom']) expect(ofReceipt).not.toHaveProperty(field);

  const recorded = [ofPrice, ofCooking, ofRecipe].map(({ at }) => parseUtcTime(at));
  expect(recorded, 'the newest first').toEqual(recorded.toSorted((one, other) => other - one));
  expect(Math.min(...recorded), 'by the clock of the database').toBeGreaterThanOrEqual(startedAt - 1);
  expect(Math.max(...recorded)).toBeLessThanOrEqual(finishedAt + 1);
  expect(new Set(entries.map(({ id }) => id)).size).toBe(entries.length);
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

interface Recorded {
  readonly what: string;
  readonly tables: ReadonlyMap<string, unknown>;
}

/** Tables that get something with a recipe, a cooking or a correction. */
async function recordEverything(kitchen: Kitchen): Promise<Recorded[]> {
  const { stock } = kitchen;
  const [oil, sauce, user] = await Promise.all([kitchen.goods(), kitchen.preparation(), stock.user()]);
  const warehouse = stock.newWarehouse();
  const receipt = documentOf(warehouse, [documentLine(oil, '5', '250')], { happenedAt: minutesAgo(30) });
  await stock.record('goods_receipt', receipt, user);
  const recipe = recipeOf(sauce, '1', [take(oil, '1')]);
  const ofRecipe = await kitchen.tablesAddedTo(async () => {
    await kitchen.record(recipe, user);
  });
  // The first one also makes the balance of the sauce, and balances may be changed.
  await kitchen.cook(warehouse, recipe, '1');
  const ofCooking = await kitchen.tablesAddedTo(async () => {
    await kitchen.cook(warehouse, recipe, '1');
  });
  const ofCorrection = await kitchen.tablesAddedTo(async () => {
    await kitchen.api.sendCorrection('goods_receipt', receipt.id, correctionOf(1, { 1: '260' }), user);
  });
  return [
    { what: 'a recipe', tables: ofRecipe },
    { what: 'a cooking', tables: ofCooking },
    { what: 'a correction', tables: ofCorrection },
  ];
}

test('PostgreSQL itself lets the server only read and add to recipes, cookings and corrections', async ({ kitchen, stock }) => {
  const { container } = stock;
  const recorded = await recordEverything(kitchen);
  for (const { what, tables } of recorded) {
    expect(tables.size, `${what} is written into the log and into tables of its own`).toBeGreaterThanOrEqual(2);
    expect([...tables.keys()].filter((name) => name.endsWith('.audit_log')), what).toHaveLength(1);
  }
  const names = [...new Set(recorded.flatMap(({ tables }) => [...tables.keys()]))];
  const before = names.map((table) => readRows(container, table));
  const calculated: string[] = [];

  for (const table of names) {
    const granted = query(
      container,
      `select string_agg(name, ' ' order by name) from unnest(array['SELECT', 'INSERT', 'DELETE', 'TRUNCATE', 'TRIGGER']) as name
       where has_table_privilege('rms_app', '${table}', name)
       union all select 'UPDATE' where has_any_column_privilege('rms_app', '${table}', 'UPDATE')`,
    );
    if (granted !== 'INSERT SELECT') {
      calculated.push(table);
      continue;
    }
    const column = query(
      container,
      `select quote_ident(attname) from pg_attribute where attrelid = '${table}'::regclass and attnum > 0 and not attisdropped limit 1`,
    );
    for (const attempt of [`update ${table} set ${column} = ${column}`, `delete from ${table}`, `truncate ${table} cascade`, `drop table ${table} cascade`]) {
      expect.soft(refusalOf(container, attempt), attempt).toMatch(INSUFFICIENT_PRIVILEGE);
    }
  }

  // Whatever the server may change must not be known only there: the documents bring all of it back.
  for (const table of calculated) query(container, `delete from ${table}`);
  if (calculated.length > 0) await kitchen.recalculate();
  for (const [index, table] of names.entries()) expect(readRows(container, table), `${table} is as it was`).toEqual(before[index]);
});

test('nobody turns goods into a preparation or the other way round under the role of the server', async ({ stock }) => {
  for (const attempt of [`update rms.stock_items set kind = 'goods'`, `insert into rms.stock_items (name, unit) values ('Лишнее', 'kg')`]) {
    expect(refusalOf(stock.container, attempt), attempt).toMatch(INSUFFICIENT_PRIVILEGE);
  }
});
