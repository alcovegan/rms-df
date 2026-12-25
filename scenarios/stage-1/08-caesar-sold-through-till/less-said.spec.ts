import { shareExchange } from '../../support/exchange.js';
import { test } from '../../support/fixtures.js';
import { take } from '../../support/kitchen-api.js';
import { Kitchen } from '../../support/kitchen-system.js';
import { findFreePort } from '../../support/ports.js';
import { expect, type ShiftSource, Shop, Trade } from '../../support/sales-system.js';
import { type IikoShift, SmallIiko } from '../../support/small-iiko.js';
import { StockSystem } from '../../support/stock-system.js';
import { nextDay, rowsOfList, tillDay } from '../../support/training-shifts.js';
import { rowsOf, salesReport } from '../../support/training-till.js';

/** RMS asks an iiko of its own here. It says less than before, and the training till beside it is not the one RMS asks. */
test.describe.configure({ mode: 'default', timeout: 90_000 });

const SILENT: Partial<IikoShift> = { hasNoCloseTimes: true, hasNoPointOfSale: true };

const exchange = shareExchange();
let iiko: SmallIiko | undefined;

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

test.beforeEach(() => theIiko().reset());

test.afterAll(() => iiko?.close());

function openShop(habits: () => Partial<IikoShift>): Shop {
  const { system, till } = exchange();
  const source: ShiftSource = {
    put: (...shifts) => theIiko().put(...shifts.map((shift) => ({ ...shift, ...habits() }))),
    ids: () => Promise.reject(new Error('These scenarios have one shift in a shop')),
  };
  return new Shop(new Trade(new Kitchen(new StockSystem(system, till, {})), source));
}

test('a till that stops naming the times and the point of sale makes RMS forget neither, while the shift grows, closes and is corrected', async () => {
  let habits: Partial<IikoShift> = {};
  const shop = openShop(() => habits);
  const oil = await shop.goods('l');
  const dish = await shop.dish([take(oil, '1')]);
  await shop.open([[oil, '10', '100']], 300);
  const first = shop.receipt(200, shop.line(dish, '1'));
  const second = shop.receipt(80, shop.line(dish, '1'));
  // Nine litres for 900 are left by the first sale, and one for 1100 comes: from then on a litre is 200.
  await shop.receive([[oil, '1', '1100']], 90);
  const open = shop.shift([first], { closedAt: null });
  const begun = await shop.sell(open);
  expect(begun.costing.cost).toBe('100');

  habits = SILENT;
  const grown = await shop.sell({ ...open, receipts: [first, second] });
  expect(grown.pointOfSale).toEqual(begun.pointOfSale);
  expect(grown.costing, 'the first one as before, the second one when it was loaded').toMatchObject({ state: 'calculated', cost: '300', revenueWithoutCost: '0' });

  const closed = await shop.sell({ ...open, receipts: [first, second], closedAt: shop.local(60) });
  expect(closed.pointOfSale).toEqual(begun.pointOfSale);
  expect(closed.costing.cost, 'the second one when the shift was closed').toBe('300');
  expect(closed.versions).toHaveLength(1);

  const corrected = await shop.sell({ ...open, receipts: [first, { ...second, lines: [shop.line(dish, '2')] }], closedAt: shop.local(60) });
  expect(corrected.pointOfSale).toEqual(begun.pointOfSale);
  expect(corrected.costing).toMatchObject({ cost: '500', revenueWithoutCost: '0' });
  expect(corrected.versions).toHaveLength(2);
  // 1000 and 1100 have come, 500 are sold.
  expect(await shop.readStock()).toEqual({ [oil.id]: { quantity: '8', cost: '1600', averagePrice: '200' } });
});

test('with a till of your own `pnpm till:sell` and `pnpm till:close` refuse in words, and the training till stays as it is', async () => {
  const { system, till } = exchange();
  const shop = openShop(() => ({}));
  const shift = shop.shift([shop.receipt(5, { dishCode: '00012', dishName: 'Салат «Цезарь»', quantity: '1', sum: '450' })], {
    accountingDay: tillDay(),
    openedAt: `${tillDay()}T00:00:01`,
    closedAt: null,
  });
  await till.putShifts(shift);

  for (const args of [['till:sell', '10'], ['till:close']]) {
    const { exitCode, output } = await system.runCommand(...args);
    expect.soft(exitCode, output).toBe(1);
    expect.soft(output).toMatch(/касс/i);
    expect.soft(output, 'what is in the way').toMatch(/TILL_URL|учебн/i);
    expect.soft(output, 'nothing is promised').not.toMatch(/Продано|за 15 секунд/i);
    expect.soft(output).not.toMatch(/ECONNREFUSED|TypeError|fetch failed|\n\s+at |node:internal/);
  }

  const question = { groupBy: ['SessionNum'], aggregates: ['UniqOrderId'], from: tillDay(), to: nextDay(tillDay()) };
  const { sales, open } = await till.withPlace(async (token) => ({
    sales: rowsOf(await till.reportSales(token, salesReport(question))),
    open: rowsOfList((await till.listShifts(token, tillDay(), tillDay(), 'OPEN')).text).map((row) => Number(row['sessionNumber'])),
  }));
  expect(sales).toEqual([{ SessionNum: shift.number, UniqOrderId: 1 }]);
  expect(open).toEqual([shift.number]);
});
