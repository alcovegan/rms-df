import { query, queryInBackground } from '../../support/database.js';
import { take } from '../../support/kitchen-api.js';
import { expect, Shop, test } from '../../support/sales-system.js';
import { documentLine, documentOf } from '../../support/stock-api.js';
import { waitFor } from '../../support/waiting.js';

/** What people do and what changes while RMS is still busy with writing off sales. */
test.describe.configure({ mode: 'default', timeout: 120_000 });

const HOLDER = 'scenario_holder';
/** Nobody holds the stock for longer, whatever happens to the scenario. */
const MOST_HELD_SECONDS = 60;
const STEP_TIMEOUT_MS = 20_000;
const ROUNDS = 3;
const ROUNDS_OF_REFUSALS = 4;
const AT_ONCE = 5;
const MOST_ANSWER_MS = 5_000;
/** Everybody who has got an answer stops waiting in the database within this time. */
const MOST_WAITING_MS = 1_500;

/** Everything can be read, but whoever wants to write a balance waits until the returned function is called. */
async function holdStock(container: string): Promise<() => Promise<void>> {
  const held = queryInBackground(
    container,
    `begin; set local application_name = '${HOLDER}'; lock table rms.stock_balances in exclusive mode; select pg_sleep(${MOST_HELD_SECONDS}); commit`,
    // Its connection is ended below, and psql says so.
  ).catch(() => undefined);
  await waitFor('the stock is held', STEP_TIMEOUT_MS, () =>
    query(container, "select count(*) from pg_locks where relation = 'rms.stock_balances'::regclass and mode = 'ExclusiveLock' and granted") === '1' ? true : undefined,
  );
  return async () => {
    query(container, `select pg_terminate_backend(pid) from pg_stat_activity where application_name = '${HOLDER}'`);
    await held;
  };
}

/** How many connections of the server wait for somebody else in the database. */
function countWaiting(container: string): number {
  return Number(query(container, "select count(*) from pg_stat_activity where wait_event_type = 'Lock' and client_addr is not null"));
}

test('a recipe that is recorded in the middle of a write-off is not forgotten', async ({ shop, trade }) => {
  const { container } = trade;
  const oil = await shop.goods('l');
  const dish = await shop.dish([take(oil, '1')]);
  await shop.open([[oil, '1000', '100']], 200);
  const shift = shop.shift([shop.receipt(60, shop.line(dish, '2'))]);
  await shop.sell(shift);
  await shop.check('before');

  for (let round = 1; round <= ROUNDS; round += 1) {
    const release = await holdStock(container);
    try {
      await shop.recipe(dish, [take(oil, String(round * 10))]);
      await waitFor('RMS writes off by the first recipe', STEP_TIMEOUT_MS, () => (countWaiting(container) > 0 ? true : undefined));
      await shop.recipe(dish, [take(oil, String(round * 10 + 1))]);
    } finally {
      await release();
    }
    await shop.check(`round ${round}`);
    await trade.stock.shifts.waitForSuccesses();
    await shop.check(`round ${round}, after one more visit to the till`);
  }
  expect((await shop.costsOf(shift.number)).costing.cost, '2 x 31 litres at 100').toBe('6200');
});

test('a point of sale that gets another warehouse takes its earlier sales along', async ({ shop, trade }) => {
  const other = new Shop(trade);
  const oil = await shop.goods('l');
  const dish = await shop.dish([take(oil, '1')]);
  await shop.open([[oil, '10', '100']], 200);
  await other.open([[oil, '10', '700']], 200);
  const shift = shop.shift([shop.receipt(60, shop.line(dish, '3'))]);
  const before = await shop.sell(shift);
  expect(before.costing.cost).toBe('300');

  query(trade.container, `update rms.points_of_sale set warehouse_id = '${other.warehouse.id}' where id = '${shop.point.id}'`);

  const left = { [oil.id]: { quantity: '7', cost: '4900', averagePrice: '700' } };
  const untouched = { [oil.id]: { quantity: '10', cost: '1000', averagePrice: '100' } };
  // Nobody tells RMS of it. It finds out by itself, at a visit to the till at the latest.
  await expect.poll(() => other.readStock(), { message: 'taken from the other warehouse', timeout: STEP_TIMEOUT_MS }).toEqual(left);
  await expect.poll(() => shop.readStock(), { message: 'as if it had never been sold here', timeout: STEP_TIMEOUT_MS }).toEqual(untouched);
  const after = await trade.api.waitForCosts(shift.number);
  expect([after.costing.cost, after.pointOfSale?.warehouseName]).toEqual(['2100', other.warehouse.name]);
  expect(after.versions, 'the till has not changed anything').toEqual(before.versions);
});

test('whoever is refused because the stock is busy does not go on waiting in the database, and nothing of it is recorded', async ({ shop, trade }) => {
  const { container, stock } = trade;
  const oil = await shop.goods('l');
  await shop.open([[oil, '10', '100']], 200);
  const user = await stock.user();
  const receipts = Array.from({ length: ROUNDS_OF_REFUSALS * AT_ONCE }, () => documentOf(shop.warehouse, [documentLine(oil, '1', '100')], { happenedAt: shop.iso(10) }));
  const send = (own: typeof receipts) => Promise.all(own.map((receipt) => stock.api.send('goods_receipt', receipt, user)));

  const release = await holdStock(container);
  try {
    for (let round = 0; round < ROUNDS_OF_REFUSALS; round += 1) {
      const answers = await send(receipts.slice(round * AT_ONCE, (round + 1) * AT_ONCE));
      for (const answer of answers) {
        expect(answer).toMatchObject({ status: 503, body: { error: 'database_unavailable' } });
        expect(answer.durationMs).toBeLessThan(MOST_ANSWER_MS);
      }
    }
    await expect.poll(() => countWaiting(container), { message: 'nobody waits any more', timeout: MOST_WAITING_MS }).toBe(0);
    expect(await shop.readStock()).toMatchObject({ [oil.id]: { quantity: '10' } });
  } finally {
    await release();
  }

  await expect.poll(() => shop.readStock(), 'nothing is recorded after a refusal').toMatchObject({ [oil.id]: { quantity: '10' } });
  for (let round = 0; round < 2; round += 1) {
    for (const receipt of receipts) expect((await stock.api.send('goods_receipt', receipt, user)).status).toBeLessThan(300);
  }
  expect(await shop.readStock(), 'every receipt once').toMatchObject({ [oil.id]: { quantity: String(10 + receipts.length), cost: String(1000 + receipts.length * 100) } });
});
