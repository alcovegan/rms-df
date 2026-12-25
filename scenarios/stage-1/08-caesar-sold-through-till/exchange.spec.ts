import { changedTables, countRows } from '../../support/database.js';
import { shareExchange } from '../../support/exchange.js';
import { test } from '../../support/fixtures.js';
import { take } from '../../support/kitchen-api.js';
import { Kitchen } from '../../support/kitchen-system.js';
import { findFreePort } from '../../support/ports.js';
import { expect, type ShiftSource, Shop, Trade, type TradeDish } from '../../support/sales-system.js';
import { type IikoShift, SmallIiko } from '../../support/small-iiko.js';
import { StockSystem } from '../../support/stock-system.js';
import { waitFor } from '../../support/waiting.js';

/**
 * What RMS asks the till for since it writes off what was sold, and what it does with an iiko that tells less than the
 * training till: no times of the receipts, no code of a dish, numbers with a tail.
 */
const TIMEOUT_MS = 30_000;
/** iiko recommends no more. */
const MOST_FIELDS = 7;

test.describe.configure({ mode: 'default', timeout: 90_000 });

const exchange = shareExchange();
let iiko: SmallIiko | undefined;
let habits: Partial<IikoShift> = {};

function theIiko(): SmallIiko {
  if (!iiko) throw new Error('The small iiko is not open');
  return iiko;
}

test.beforeAll(async () => {
  const { system, till, line } = exchange();
  iiko = new SmallIiko(await findFreePort(), till.access);
  await iiko.open();
  line.leadTo(iiko.url);
  const { exitCode, output } = await system.runCommand('group:create', 'M');
  expect(exitCode, output).toBe(0);
});

test.beforeEach(() => {
  theIiko().reset();
  habits = {};
});

test.afterAll(() => iiko?.close());

function openShop(): Shop {
  const { system, till } = exchange();
  const source: ShiftSource = {
    put: (...shifts) => theIiko().put(...shifts.map((shift) => ({ ...shift, ...habits, number: shift.number, receipts: shift.receipts }))),
    ids: () => Promise.reject(new Error('These scenarios have one shift in a shop')),
  };
  return new Shop(new Trade(new Kitchen(new StockSystem(system, till, {})), source));
}

test('two questions about sales for a period as before, with the time of the receipts and not too many fields', async () => {
  const shop = openShop();
  const { api } = exchange();
  await shop.put(shop.shift([shop.receipt(60, shop.line(shop.bareDish(), '1'))]));
  await api.waitForSuccesses(2);
  const { questions } = theIiko();
  const last = Math.max(...questions.map(({ visit }) => visit));

  // The last visit may still be going on.
  const whole = questions.filter(({ visit }) => visit === last - 1);
  const sales = whole.filter(({ errand }) => errand === 'sales');

  expect(whole.map(({ errand }) => errand)).toEqual(['shifts', 'sales', 'sales']);
  for (const { fields = [] } of sales) expect(fields.length, fields.join(', ')).toBeLessThanOrEqual(MOST_FIELDS);
  const [ofShift, ofDishes] = sales.toSorted((one) => (one.fields?.includes('UniqOrderId') ? -1 : 1));
  expect(ofShift?.fields?.toSorted()).toEqual(
    ['OpenDate.Typed', 'SessionNum', 'OrderNum', 'CloseTime', 'UniqOrderId', 'DishAmountInt', 'DishDiscountSumInt'].toSorted(),
  );
  expect(ofDishes?.fields?.toSorted(), 'as it was').toEqual(
    ['OpenDate.Typed', 'SessionNum', 'OrderNum', 'DishCode', 'DishName', 'DishAmountInt', 'DishDiscountSumInt'].toSorted(),
  );
});

test('numbers with a tail and rows in another order every time: exact costs, one version, nothing written twice', async () => {
  const shop = openShop();
  const { api, system } = exchange();
  const oil = await shop.goods('l');
  const dish = await shop.dish([take(oil, '0.333')], { price: '100' });
  await shop.open([[oil, '10', '99.99']], 200);
  theIiko().behave({ hasTails: true });
  const receipts = ['0.35', '1.1', '0.7', '2.3'].map((quantity, index) => shop.receipt(60 + index, shop.line(dish, quantity)));

  const sold = await shop.sell(shop.shift(receipts));
  await shop.check('with tails');
  const rows = countRows(system.databaseContainer);
  await api.waitForSuccesses(3);

  expect(changedTables(rows, countRows(system.databaseContainer))).toEqual([]);
  expect(await shop.costsOf(sold.number)).toEqual(sold);
  expect(sold.versions).toHaveLength(1);
});

test('a closed shift without times of its receipts was sold when it was closed', async () => {
  const shop = openShop();
  const { api } = exchange();
  const oil = await shop.goods('l');
  const dish = await shop.dish([take(oil, '1')]);
  await shop.open([[oil, '1', '100']], 300);
  await shop.receive([[oil, '1', '300']], 90);
  await shop.receive([[oil, '1', '800']], 30);
  habits = { hasNoCloseTimes: true };
  const shift = shop.shift([shop.receipt(200, shop.line(dish, '1'))], { closedAt: shop.local(60) });

  const sold = await shop.sell(shift);

  expect(sold.costing.cost).toBe('200');
  await api.waitForSuccesses(2);
  expect(await shop.costsOf(shift.number), 'the same every time').toEqual(sold);
});

test('an open shift without times was sold when it was loaded, and once it is closed, when it was closed', async () => {
  const shop = openShop();
  const { api } = exchange();
  const oil = await shop.goods('l');
  const dish = await shop.dish([take(oil, '1')]);
  await shop.open([[oil, '1', '100']], 300);
  await shop.receive([[oil, '1', '300']], 90);
  await shop.receive([[oil, '2', '800']], 1);
  habits = { hasNoCloseTimes: true };
  const shift = shop.shift([shop.receipt(200, shop.line(dish, '1'))], { closedAt: null });

  const open = await shop.sell(shift);
  expect(open.costing.cost, '2000 for four litres').toBe('500');
  // What arrives now arrives after the sale, although the till is asked about the same shift again and again.
  await shop.receive([[oil, '100', '9000']], (Date.parse(shop.iso(0)) - Date.now()) / 60_000);
  await api.waitForSuccesses(3);
  expect(await shop.costsOf(shift.number), 'the clock goes on, the numbers stay').toEqual(open);

  const closed = await shop.sell({ ...shift, closedAt: shop.local(60) });
  expect(closed.costing.cost).toBe('200');
  expect(closed.versions).toHaveLength(1);
});

test('a sale without a code is not matched, even if RMS has a dish with that name', async () => {
  const shop = openShop();
  const oil = await shop.goods('l');
  const dish = await shop.dish([take(oil, '1')]);
  await shop.open([[oil, '10', '100']], 300);
  const nameless: TradeDish = { ...dish, code: '' };
  await shop.put(shop.shift([shop.receipt(60, shop.line(nameless, '2'), shop.line(dish, '1'))]));
  const [shift] = await waitFor('the shift is there', TIMEOUT_MS, async () => {
    const all = (await shop.trade.api.shifts()).filter(({ total }) => total === '1350');
    return all.length > 0 ? all : undefined;
  });

  const { dishes, costing } = await shop.trade.api.waitForCosts(shift?.number ?? 0);

  expect(dishes.map(({ dishCode, dishName, problem, dish: match }) => [dishCode, dishName, problem, match?.id ?? null])).toEqual([
    [null, dish.name, 'unmatched', null],
    [dish.code, dish.name, null, dish.id],
  ]);
  expect(costing).toMatchObject({ cost: '100', revenueWithoutCost: '900' });
});
