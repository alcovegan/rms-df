import { countRows, query, readRows, type Row } from '../../support/database.js';
import { createRandom, exactStock, type PricedQuantity, randomLine } from '../../support/exact-stock.js';
import { documentLine, documentOf, minutesAgo, type Named, type StockRow } from '../../support/stock-api.js';
import { CREAM, EGG, expect, type StockSystem, test } from '../../support/stock-system.js';
import { plainAmount } from '../../support/training-shifts.js';

/** Calculated balances can be thrown away: the documents know everything (docs/adr/0005). */
test.describe.configure({ mode: 'default', timeout: 90_000 });

const RECALCULATE = 'stock:recalculate';

/** The table of calculated balances and the names of its columns, found by the values that stand in them. */
interface Balances {
  readonly table: string;
  readonly warehouse: string;
  readonly item: string;
  readonly quantity: string;
  readonly cost: string;
}

function isSameNumber(value: unknown, expected: string): boolean {
  return typeof value === 'number' && value === Number(expected);
}

/** The name of the column that has the value in this row. */
function columnOf(row: Row, isExpected: (value: unknown) => boolean): string | undefined {
  return Object.keys(row).find((name) => isExpected(row[name]));
}

/** A balance has the sums of two receipts, which no document has. */
async function findBalances(stock: StockSystem): Promise<Balances> {
  const warehouse = stock.newWarehouse();
  const chicken = await stock.item();
  for (const [quantity, price] of [['5.25', '340'], ['9.5', '360']] as const) {
    await stock.record('goods_receipt', documentOf(warehouse, [documentLine(chicken, quantity, price)]));
  }
  for (const table of countRows(stock.container).keys()) {
    for (const row of readRows(stock.container, table)) {
      const found = {
        warehouse: columnOf(row, (value) => value === warehouse.id),
        item: columnOf(row, (value) => value === chicken.id),
        quantity: columnOf(row, (value) => isSameNumber(value, '14.75')),
        cost: columnOf(row, (value) => isSameNumber(value, '5205')),
      };
      const { warehouse: owner, item, quantity, cost } = found;
      if (owner && item && quantity && cost) return { table, warehouse: owner, item, quantity, cost };
    }
  }
  throw new Error('No table keeps the quantity and the cost of an item in a warehouse');
}

/** Every number of the table to its last digit, as text. */
function readBalances(stock: StockSystem, { table, warehouse, item, quantity, cost }: Balances): string[] {
  const rows = query(
    stock.container,
    `select ${warehouse}, ${item}, ${quantity}::text, ${cost}::text from ${table} order by 1, 2`,
  );
  return rows.split('\n').map((row) => {
    const [owner = '', what = '', amount = '', value = ''] = row.split('|');
    return [owner, what, plainAmount(amount), plainAmount(value)].join(' ');
  });
}

async function recalculate(stock: StockSystem): Promise<string> {
  const { exitCode, output } = await stock.system.runCommand(RECALCULATE);
  expect(exitCode, output).toBe(0);
  return output;
}

/** Whole numbers that stand alone: neither parts of a time or of an id, nor what `pnpm` prints about the command itself. */
function numbersIn(output: string): number[] {
  const said = output.split('\n').filter((line) => !line.startsWith('$') && !line.startsWith('>'));
  return (said.join('\n').match(/(?<![\w.-])(?<!\d:)\d+(?![\w-]|[.:]\d)/g) ?? []).map(Number);
}

/** Several warehouses with numbers that have no easy average. */
async function fillWarehouses(stock: StockSystem): Promise<{ warehouses: Named[]; before: StockRow[][] }> {
  const [user, ...items] = await Promise.all([stock.user(), stock.item(), stock.item(CREAM), stock.item(EGG)]);
  const random = createRandom(340);
  const warehouses = [stock.newWarehouse(), stock.newWarehouse()];
  for (const warehouse of warehouses) {
    const opening = items.map((item) => ({ ...randomLine(random), stockItemId: item.id }));
    await stock.record('stocktake', documentOf(warehouse, opening, { happenedAt: minutesAgo(60) }), user);
    for (let index = 0; index < 5; index += 1) {
      const lines = items.flatMap((item) => [1, 2].map(() => ({ ...randomLine(random), stockItemId: item.id })));
      await stock.record('goods_receipt', documentOf(warehouse, lines, { happenedAt: minutesAgo(10 + random(40)) }), user);
    }
  }
  return { warehouses, before: await Promise.all(warehouses.map((warehouse) => stock.api.stock(warehouse))) };
}

test('balances that were thrown away come back from the documents to the last digit', async ({ stock }) => {
  const balances = await findBalances(stock);
  const { warehouses, before } = await fillWarehouses(stock);
  const stored = readBalances(stock, balances);
  const read = () => Promise.all(warehouses.map((warehouse) => stock.api.stock(warehouse)));

  query(stock.container, `delete from ${balances.table}`);
  await recalculate(stock);
  expect(await read()).toEqual(before);
  expect(readBalances(stock, balances)).toEqual(stored);

  await recalculate(stock);
  expect(readBalances(stock, balances), 'once more changes nothing').toEqual(stored);

  // The next receipt continues from what was calculated.
  const [warehouse] = warehouses;
  const [row] = before[0] ?? [];
  if (!warehouse || !row) throw new Error('The first warehouse is not empty');
  const next = documentOf(warehouse, [{ stockItemId: row.stockItemId, quantity: '1', price: '0' }]);
  await stock.record('goods_receipt', next);
  const after = (await stock.api.stock(warehouse)).find(({ stockItemId }) => stockItemId === row.stockItemId);
  expect(after?.cost).toBe(row.cost);
});

test('spoiled balances are repaired, and the command tells how many there were and how many differed', async ({ stock }) => {
  const balances = await findBalances(stock);
  const { table, warehouse: owner, item, quantity, cost } = balances;
  const { warehouses } = await fillWarehouses(stock);
  const [first, second] = warehouses;
  if (!first || !second) throw new Error('There are two warehouses');
  await recalculate(stock);
  const right = readBalances(stock, balances);
  const total = right.length;
  const chicken = await stock.item();

  // The smallest possible differences: one in a quantity, two in a cost.
  const isChicken = `${item} = '${chicken.id}'`;
  query(stock.container, `update ${table} set ${quantity} = ${quantity} + 0.001 where ${owner} = '${first.id}' and ${isChicken}`);
  query(stock.container, `update ${table} set ${cost} = ${cost} - 0.00001 where ${owner} = '${second.id}' and not ${isChicken}`);
  expect(readBalances(stock, balances)).not.toEqual(right);
  const report = await recalculate(stock);

  expect(readBalances(stock, balances)).toEqual(right);
  expect(numbersIn(report), `${total} balances, 3 of them differed: ${report}`).toEqual(expect.arrayContaining([total, 3]));

  const calm = await recalculate(stock);
  expect(numbersIn(calm), `${total} balances: ${calm}`).toContain(total);
  const isCalm = numbersIn(calm).includes(0) || /совпа|ни один|не было|нет /i.test(calm);
  expect(isCalm, `none differs any more: ${calm}`).toBe(true);
});

test('a balance that no document knows disappears', async ({ stock }) => {
  const balances = await findBalances(stock);
  const { table, warehouse: owner, item } = balances;
  const [chicken, cream] = await Promise.all([stock.item(), stock.item(CREAM)]);
  const warehouse = stock.newWarehouse();
  await stock.record('goods_receipt', documentOf(warehouse, [documentLine(chicken, '5', '340')]));
  const right = readBalances(stock, balances);
  // If a row has an id of its own, it has to be another one.
  const change = `jsonb_build_object('${item}', '${cream.id}') ||
    case when to_jsonb(t) ? 'id' then jsonb_build_object('id', gen_random_uuid()) else '{}' end`;
  query(
    stock.container,
    `insert into ${table} select (jsonb_populate_record(t, ${change})).* from ${table} t where ${owner} = '${warehouse.id}'`,
  );
  expect(readBalances(stock, balances)).toHaveLength(right.length + 1);

  await recalculate(stock);

  expect(readBalances(stock, balances)).toEqual(right);
});

test('receipts that arrive during the calculation are not lost', async ({ stock }) => {
  // In turns: a receipt that waits for the calculation may repair its own warehouse, but not the ones before it.
  const deliveries = Array.from({ length: 5 }, () => ({ warehouse: stock.newWarehouse(), received: [] as PricedQuantity[] }));
  const [chicken, user] = await Promise.all([stock.item(), stock.user()]);
  const random = createRandom(7);
  let isCalculating = true;
  const calculation = recalculate(stock).finally(() => {
    isCalculating = false;
  });

  for (let index = 0; isCalculating || index < deliveries.length; index += 1) {
    const delivery = deliveries[index % deliveries.length];
    if (!delivery) throw new Error('There is always a warehouse');
    const line = randomLine(random);
    const body = documentOf(delivery.warehouse, [documentLine(chicken, line.quantity, line.price)]);
    let { status } = await stock.api.send('goods_receipt', body, user);
    // The server may give up waiting for its turn, then a phone sends the same document again.
    for (let attempt = 1; status >= 500 && attempt <= 10; attempt += 1) {
      ({ status } = await stock.api.send('goods_receipt', body, user));
    }
    expect([200, 201]).toContain(status);
    delivery.received.push(line);
  }
  await calculation;

  for (const { warehouse, received } of deliveries) {
    const { quantity, cost } = exactStock(received);
    expect(await stock.onlyRow(warehouse), `after ${received.length} receipts`).toMatchObject({ quantity, cost });
  }
});
