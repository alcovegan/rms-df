import { setTimeout as sleep } from 'node:timers/promises';

import { countRows, query, queryInBackground } from '../../support/database.js';
import { connectTill, fastExchange } from '../../support/exchange.js';
import { allowStarts } from '../../support/fixtures.js';
import { take } from '../../support/kitchen-api.js';
import { Kitchen } from '../../support/kitchen-system.js';
import { findFreePort } from '../../support/ports.js';
import { expect, type ShiftSource, Shop, test, Trade } from '../../support/sales-system.js';
import { SmallIiko } from '../../support/small-iiko.js';
import { documentLine, documentOf } from '../../support/stock-api.js';
import { StockSystem } from '../../support/stock-system.js';
import { findFreePorts } from '../../support/system.js';
import { waitFor } from '../../support/waiting.js';

/** A shift is saved first and written off right after. Everything calculated can be made again. */
test.describe.configure({ mode: 'default', timeout: 120_000 });

const MOST_SECONDS_BEHIND = 5;
/** "Soon" after a failure. */
const RETRY_TIMEOUT_MS = 30_000;
/** Several visits to the till fit into it. */
const BUSY_SECONDS = 9;
const SHOPS = 7;
const LEAST_ROUNDS = 8;
const PAUSE_BETWEEN_ROUNDS_MS = 400;
const REFUSAL = 'scenario_refusal';

/** From now on PostgreSQL refuses to write a balance of these warehouses. */
function blockStock(container: string, ...warehouseIds: readonly string[]): void {
  query(
    container,
    `create schema ${REFUSAL}; create function ${REFUSAL}.refuse() returns trigger language plpgsql as
     $$ begin if coalesce(new.warehouse_id, old.warehouse_id) = any ('{${warehouseIds.join(',')}}') then raise exception 'the stock of the scenario is closed'; end if; return coalesce(new, old); end $$;
     create trigger scenario_refusal before insert or update or delete on rms.stock_balances for each row execute function ${REFUSAL}.refuse()`,
  );
}

function releaseBlock(container: string): void {
  query(container, `drop schema if exists ${REFUSAL} cascade`);
}

test('stock and costs follow the shift within five seconds', async ({ shop, trade }) => {
  const oil = await shop.goods('l');
  const dish = await shop.dish([take(oil, '1')]);
  await shop.open([[oil, '100', '100']], 200);
  for (let round = 1; round <= 3; round += 1) {
    const shift = shop.shift([shop.receipt(60, shop.line(dish, String(round)))]);
    await shop.put(shift);
    await trade.stock.shifts.waitForShift(shift.number);
    const startedAt = performance.now();
    await shop.costsOf(shift.number);
    expect((performance.now() - startedAt) / 1000, `shift ${round}`).toBeLessThan(MOST_SECONDS_BEHIND);
  }
  await shop.check('three shifts');
});

test('a stock that cannot be written keeps nobody from saving shifts, and it is caught up soon', async ({ shop, trade }) => {
  // Every second one is blocked: in whatever order somebody goes through them, a free one comes after a blocked one.
  const shops = Array.from({ length: SHOPS }, () => new Shop(trade)).toSorted((one, other) => (one.warehouse.id < other.warehouse.id ? -1 : 1));
  const [closed, others] = [shops.filter((_one, index) => index % 2 === 1), shops.filter((_one, index) => index % 2 === 0)];
  const [blocked = shop] = closed;
  const oil = await shop.goods('l');
  const dish = await shop.dish([take(oil, '1')]);
  for (const one of shops) await one.open([[oil, '10', '100']], 200);
  const here = blocked.shift([shop.receipt(60, shop.line(dish, '2'))]);
  const sellThree = (all: readonly Shop[]) => all.map((one) => one.shift([shop.receipt(60, shop.line(dish, '3'))]));
  const there = sellThree(others);
  const { container, stock } = trade;
  try {
    blockStock(container, ...closed.map(({ warehouse }) => warehouse.id));
    await stock.till.putShifts(here, ...there, ...sellThree(closed.slice(1)));

    const saved = await stock.shifts.waitForShift(here.number);
    expect(saved.total).toBe('900');
    for (const { number } of there) expect((await trade.api.waitForCosts(number)).costing.cost, 'the other warehouses go on').toBe('300');
    await stock.shifts.waitForSuccesses(2);
    expect((await trade.api.shiftWithNumber(here.number))?.costing.state).toBe('calculating');
    expect((await trade.api.details(saved.id)).costing.state).toBe('calculating');
    expect((await stock.shifts.read()).exchange.state, 'with the till everything is well').toBe('ok');
    expect(await blocked.readStock()).toMatchObject({ [oil.id]: { quantity: '10' } });
  } finally {
    releaseBlock(container);
  }

  const { costing } = await waitFor('the shift is caught up', RETRY_TIMEOUT_MS, async () => {
    const shift = await trade.api.shiftWithNumber(here.number);
    return shift?.costing.state === 'calculated' ? shift : undefined;
  });
  expect(costing).toEqual({ state: 'calculated', cost: '200', foodCost: '22.2', revenueWithoutCost: '0' });
  expect(await blocked.readStock()).toEqual({ [oil.id]: { quantity: '8', cost: '800', averagePrice: '100' } });
});

test('a stock that is busy for long does not hold up the exchange with the till', async ({ shop, trade }) => {
  const oil = await shop.goods('l');
  const dish = await shop.dish([take(oil, '1')]);
  await shop.open([[oil, '10', '100']], 200);
  const { container, stock } = trade;
  const first = shop.receipt(60, shop.line(dish, '1'));
  const shift = shop.shift([first], { closedAt: null });
  // Reading goes on, whoever wants to write waits.
  const busy = queryInBackground(container, `begin; lock table rms.stock_balances in exclusive mode; select pg_sleep(${BUSY_SECONDS}); commit`);
  await waitFor('the stock is locked', BUSY_SECONDS * 1000, () => (query(container, "select count(*) from pg_locks where relation = 'rms.stock_balances'::regclass and mode = 'ExclusiveLock' and granted") === '1' ? true : undefined));
  const startedAt = performance.now();

  await shop.put(shift);
  await stock.shifts.waitForShift(shift.number);
  await stock.shifts.waitForSuccesses();
  await shop.put({ ...shift, receipts: [first, shop.receipt(50, shop.line(dish, '2'))] });
  const grown = await stock.shifts.waitForShift(shift.number, 'has grown', ({ receiptCount }) => receiptCount === 2);

  expect((performance.now() - startedAt) / 1000, 'all of that while the stock was busy').toBeLessThan(BUSY_SECONDS - 1);
  expect(grown.total).toBe('1350');
  expect((await trade.api.details(grown.id)).costing.state).toBe('calculating');
  await busy;
  await shop.check('after the stock was free again');
});

test('what was not written off is caught up after a restart, although the till says nothing new', async ({ checkout, launch, stock }) => {
  allowStarts(2);
  expect(stock.system.hasExited).toBe(false); // it has installed the packages of the checkout
  const access = { login: 'scenario', password: 'scenario-secret-8101' };
  const iiko = new SmallIiko(await findFreePort(), access);
  await iiko.open();
  const environment = { ...fastExchange({ url: iiko.url }, access) };
  try {
    const ports = await findFreePorts();
    const first = await launch({ ports, environment });
    await first.waitUntilReady();
    expect((await first.runCommand('group:create', 'M')).exitCode).toBe(0);
    const source: ShiftSource = { put: (...shifts) => iiko.put(...shifts), ids: () => Promise.resolve(new Map()) };
    const openTrade = (system: typeof first) => new Trade(new Kitchen(new StockSystem(system, connectTill(ports, checkout.directory), {})), source);
    const shop = new Shop(openTrade(first));
    const oil = await shop.goods('l');
    const dish = await shop.dish([take(oil, '1')]);
    await shop.open([[oil, '10', '100']], 200);
    blockStock(first.databaseContainer, shop.warehouse.id);
    const shift = shop.shift([shop.receipt(60, shop.line(dish, '2'))]);
    await shop.put(shift);
    const { id } = await shop.trade.stock.shifts.waitForShift(shift.number);

    first.pressCtrlC();
    await first.waitForExit(60_000);
    // The till is silent from now on: nobody reminds RMS of the shift.
    await iiko.close();
    const second = await launch({ project: first.project, ports, environment });
    await second.waitUntilReady();
    const trade = openTrade(second);
    expect((await trade.api.details(id)).costing.state).toBe('calculating');
    releaseBlock(second.databaseContainer);

    expect((await trade.api.waitForCosts(shift.number)).costing.cost).toBe('200');
    expect(await trade.stock.api.stock(shop.warehouse)).toMatchObject([{ quantity: '8', cost: '800' }]);
  } finally {
    await iiko.close();
  }
});

/**
 * The server may delete only what can be calculated again, and the lines of a shift that is going on. A table with other
 * facts of the till has `receipt` or `moment` in its name.
 */
function calculatedTables(container: string): string[] {
  return query(
    container,
    `select format('%I.%I', schemaname, tablename) from pg_tables
     where schemaname = 'rms' and has_table_privilege('rms_app', format('%I.%I', schemaname, tablename), 'DELETE')
       and tablename !~ 'sale_lines|receipt|moment'
       -- Who may sign in and is signed in cannot be calculated again.
       and tablename !~ '^(user|sign_in)_' order by 1`,
  )
    .split('\n')
    .filter((name) => name !== '');
}

test('everything calculated is thrown away or spoiled, and `pnpm stock:recalculate` makes it again to the last digit', async ({ shop, trade }) => {
  const { container, kitchen } = trade;
  const [oil, sauce, never] = [await shop.goods('l'), await shop.preparation(), await shop.goods()];
  const recipe = await kitchen.recipe(sauce, '3', [take(oil, '1')]);
  const dish = await shop.dish([take(sauce, '0.7'), take(oil, '1.1')]);
  const unknown = await shop.dish([take(oil, '0.1'), take(never, '1')]);
  await shop.open([[oil, '3', '33.33']], 300);
  await shop.cook(recipe, '1', 200);
  const shifts = [
    shop.shift([shop.receipt(150, shop.line(dish, '2')), shop.receipt(100, shop.line(unknown, '1'))]),
    shop.shift([shop.receipt(50, shop.line(dish, '1'))]),
  ];
  await shop.put(...shifts);
  await shop.receive([[oil, '2', '50']], 20);
  await shop.check('before');
  // Nothing is taken for a till that nobody knows, but its shifts are calculated as well.
  const elsewhere = new Shop(trade, { isUnknown: true });
  const homeless = await elsewhere.sell(elsewhere.shift([elsewhere.receipt(60, elsewhere.line(dish, '1'))]));
  const tables = calculatedTables(container);
  expect(tables, 'the balances and at least one table for the costs').toContain('rms.stock_balances');
  expect(tables.length).toBeGreaterThanOrEqual(2);

  await test.step('nothing is left', async () => {
    query(container, `truncate ${tables.join(', ')}`);
    expect([...countRows(container)].filter(([name, count]) => tables.includes(name) && count > 0)).toEqual([]);
    const output = await kitchen.recalculate();
    expect(output).toMatch(/\d/);
    await shop.check('after everything was deleted');
    expect(await trade.api.waitForCosts(homeless.number)).toEqual(homeless);
  });

  await test.step('every exact number is wrong by one', async () => {
    for (const table of tables) {
      const columns = query(
        container,
        `select string_agg(format('%1$I = %1$I + 1', attname), ', ') from pg_attribute
         where attrelid = '${table}'::regclass and atttypid = 'numeric'::regtype and attnum > 0 and not attisdropped`,
      );
      if (columns !== '') query(container, `update ${table} set ${columns}`);
    }
    await kitchen.recalculate();
    await shop.check('after everything was spoiled');
  });

  await test.step('once more, and nothing differs', async () => {
    expect(await kitchen.recalculate()).toMatch(/(?<!\d)0(?!\d)|нет/i);
    await shop.check('after the third time');
  });
});

test('documents and shifts at the same time, also while everything is calculated again: nothing gets lost', async ({ shop, trade }) => {
  const oil = await shop.goods('l');
  const dish = await shop.dish([take(oil, '0.3')]);
  const { stock, kitchen } = trade;
  const user = await stock.user();
  let shift = shop.shift([]);
  const send = async (index: number): Promise<void> => {
    const body = documentOf(shop.warehouse, [documentLine(oil, '1', `${100 + index}`)], { happenedAt: shop.iso(200 - index) });
    const { status } = await stock.api.send('goods_receipt', body, user);
    // Too many at once may be told to come again. Nothing is recorded then.
    if (status === 503) return send(index);
    expect(status).toBe(status === 200 ? 200 : 201);
    shop.remember(body, 'goods_receipt');
  };
  let isOver = false;
  const recalculation = kitchen.recalculate().finally(() => {
    isOver = true;
  });
  let rounds = 0;
  for (let round = 0; round < LEAST_ROUNDS || !isOver; round += 1) {
    rounds += 1;
    shift = { ...shift, receipts: [...shift.receipts, shop.receipt(150 - round, shop.line(dish, '2'))] };
    await Promise.all([shop.put(shift), ...[1, 2, 3].map((index) => send((round * 4 + index) % 190))]);
    // The till is asked every second, so that a few of the forms of the shift are really seen.
    await sleep(PAUSE_BETWEEN_ROUNDS_MS);
  }
  await recalculation;

  await shop.check(`${rounds * 3} deliveries and as many as ${rounds} forms of one shift`);
});

test('a corrected shift is saved together with its entry of the journal or not at all', async ({ shop, trade }) => {
  const oil = await shop.goods('l');
  const dish = await shop.dish([take(oil, '1')]);
  await shop.open([[oil, '10', '100']], 200);
  const first = shop.receipt(60, shop.line(dish, '1'));
  const shift = shop.shift([first]);
  const before = await shop.sell(shift);
  const { container, stock } = trade;
  try {
    query(
      container,
      `create schema ${REFUSAL}; create function ${REFUSAL}.refuse() returns trigger language plpgsql as
       $$ begin if new.action = 'shift_corrected' then raise exception 'the journal of the scenario is closed'; end if; return new; end $$;
       create trigger scenario_refusal before insert on rms.audit_log for each row execute function ${REFUSAL}.refuse()`,
    );
    await shop.put({ ...shift, receipts: [first, shop.receipt(50, shop.line(dish, '2'))] });
    await stock.shifts.waitForState('not_saved');
    expect(await trade.api.details(before.id), 'the version from before').toEqual(before);
  } finally {
    releaseBlock(container);
  }

  await shop.check('after the journal was open again');
  expect(await trade.api.correctionsOf(before.id)).toMatchObject([{ total: '1350', previousTotal: '450' }]);
});

test('PostgreSQL knows which entries of the journal belong to a document and which do not', async ({ shop, trade }) => {
  const { container } = trade;
  await shop.open([[await shop.goods(), '1', '1']], 60);
  const refusalOf = (action: string, document: string): string => {
    const sql = `insert into rms.audit_log (user_id, action, document_id, content) select user_id, '${action}', ${document}, content from rms.audit_log where document_id is not null limit 1`;
    try {
      query(container, `begin; ${sql}; rollback`);
      return 'PostgreSQL has allowed it';
    } catch (error) {
      return String(error);
    }
  };
  expect(refusalOf('goods_receipt_recorded', 'null'), 'a document without itself').toMatch(/violates check constraint/);
  expect(refusalOf('shift_corrected', 'document_id'), 'a shift is no document of a person').toMatch(/violates check constraint/);
  expect(refusalOf('shift_corrected', 'null')).toBe('PostgreSQL has allowed it');
});

test('PostgreSQL lets the server only read dishes, prices, points of sale and matches', async ({ trade }) => {
  for (const table of ['dishes', 'dish_prices', 'points_of_sale', 'dish_matches']) {
    const granted = query(
      trade.container,
      `select string_agg(name, ' ' order by name) from unnest(array['SELECT', 'INSERT', 'DELETE', 'TRUNCATE', 'TRIGGER']) as name
       where has_table_privilege('rms_app', 'rms.${table}', name)
       union all select 'UPDATE' where has_any_column_privilege('rms_app', 'rms.${table}', 'UPDATE')`,
    );
    expect.soft(granted, table).toBe('SELECT');
  }
});
