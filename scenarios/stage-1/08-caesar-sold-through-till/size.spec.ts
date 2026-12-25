import { randomUUID } from 'node:crypto';

import { allowStarts } from '../../support/fixtures.js';
import { query } from '../../support/database.js';
import { connectTill } from '../../support/exchange.js';
import { take } from '../../support/kitchen-api.js';
import { Kitchen } from '../../support/kitchen-system.js';
import { expect, Shop, test, Trade } from '../../support/sales-system.js';
import type { StatusAnswer } from '../../support/status-api.js';
import { documentLine, documentOf, type StockItem } from '../../support/stock-api.js';
import { StockSystem } from '../../support/stock-system.js';
import { findFreePorts } from '../../support/system.js';
import { tillDay } from '../../support/training-shifts.js';
import type { TrainingReceipt, TrainingShift } from '../../support/training-till.js';
import { waitFor } from '../../support/waiting.js';

/**
 * Two months of a busy place: 20 000 receipts in 60 shifts. After that a person must not wait for the past. In a system
 * of its own, so that nobody else is slowed down by it.
 */
test.describe.configure({ mode: 'default' });

const RECEIPTS = 20_000;
const DAYS = 60;
const LOAD_TIMEOUT_MS = 240_000;
const MOST_MS = 1_000;
const AT_ONCE = 10;
const DAY_MINUTES = 24 * 60;

test('after 20 000 receipts of the till a receipt of now is recorded within a second, and ten at the same moment all are', async ({ checkout, launch, stock }) => {
  allowStarts(3);
  expect(stock.system.hasExited).toBe(false); // it has installed the packages of the checkout
  const ports = await findFreePorts();
  const system = await launch({ ports, environment: { TRAINING_TILL_SHIFTS: 'none', TILL_POLL_SECONDS: '2', TILL_RETRY_SECONDS: '2' } });
  await system.waitUntilReady();
  const { exitCode, output } = await system.runCommand('group:create', 'M');
  expect(exitCode, output).toBe(0);
  const till = connectTill(ports, checkout.directory);
  const trade = new Trade(new Kitchen(new StockSystem(system, till, {})));
  const shop = new Shop(trade);
  const [chicken, sauce] = [await shop.goods(), await shop.goods()];
  const dish = await shop.dish([take(chicken, '0.15'), take(sauce, '0.03')]);
  await shop.open([[chicken, '4000', '353.1'], [sauce, '900', '300']], (DAYS + 5) * DAY_MINUTES);

  const perShift = Math.ceil(RECEIPTS / DAYS);
  const shifts = Array.from({ length: DAYS }, (_day, index): TrainingShift => {
    const day = tillDay(index - DAYS);
    const receipts = Array.from({ length: Math.min(perShift, RECEIPTS - index * perShift) }, (_receipt, place): TrainingReceipt => {
      // One receipt every two minutes from ten in the morning, every one at a second of its own.
      const seconds = 36_000 + place * 120 + (place % 60);
      const time = new Date(seconds * 1000).toISOString().slice(11, 19);
      return { number: place + 1, closedAt: `${day}T${time}`, lines: [shop.line(dish, '1')] };
    });
    return shop.shift(receipts, { number: 1001 + index, accountingDay: day, openedAt: `${day}T09:00:00`, closedAt: `${day}T23:30:00` });
  });
  expect(shifts.reduce((sum, { receipts }) => sum + receipts.length, 0)).toBe(RECEIPTS);

  await test.step('everything is loaded and written off', async () => {
    await till.putShifts(...shifts);
    await waitFor('all shifts are loaded and have their costs', LOAD_TIMEOUT_MS, async () => {
      const shown = (await trade.api.shifts()).filter(({ total }) => total !== '0');
      if (shown.length === DAYS) return shown.every(({ costing }) => costing.state === 'calculated') ? true : undefined;
      // RMS has asked its empty till already. As if that had been before all of the shifts, so it asks about them again. A
      // visit that is going on writes its own time over it, so once is not enough. All shifts of a visit are saved at once.
      query(system.databaseContainer, `update rms.till_exchange set last_success_at = last_success_at - interval '${DAYS + 3} days' where last_success_at > now() - interval '1 day'`);
      return undefined;
    });
    const rows = await trade.kitchen.rows(shop.warehouse);
    expect(rows.get(chicken.id)).toMatchObject({ quantity: '1000', cost: '353100' });
    expect(rows.get(sauce.id)).toMatchObject({ quantity: '300', cost: '90000' });
  });

  const user = await trade.stock.user();
  const receive = (item: StockItem, minutes: number, price = '360'): Promise<StatusAnswer> =>
    trade.stock.api.send('goods_receipt', documentOf(shop.warehouse, [documentLine(item, '1', price)], { id: randomUUID(), happenedAt: shop.iso(minutes) }), user);

  await test.step('one receipt of now', async () => {
    // The first one after the load may still wait for something that is done only once.
    expect((await receive(chicken, 0)).status).toBe(201);
    for (let attempt = 1; attempt <= 5; attempt += 1) {
      const answer = await receive(chicken, 0);
      expect(answer.status).toBe(201);
      expect(answer.durationMs, `receipt ${attempt}`).toBeLessThanOrEqual(MOST_MS);
    }
  });

  await test.step('ten at the same moment', async () => {
    const answers = await Promise.all(Array.from({ length: AT_ONCE }, () => receive(chicken, 0)));
    expect(answers.map(({ status }) => status)).toEqual(Array(AT_ONCE).fill(201));
    // 6 + 10 kilograms at 360 on top of 1000 at 353.10.
    expect((await trade.kitchen.rows(shop.warehouse)).get(chicken.id)).toMatchObject({ quantity: '1016', cost: '358860' });
  });

  await test.step('one more sale is counted as soon as ever', async () => {
    const last = shifts.at(-1);
    if (!last) throw new Error('There are sixty shifts');
    const longer = { ...last, receipts: [...last.receipts, { number: 5000, closedAt: `${last.accountingDay}T23:29:00`, lines: [shop.line(dish, '1')] }] };
    await till.putShifts(...shifts.slice(0, -1), longer);
    const total = String(longer.receipts.length * 450);
    await waitFor('the shift has its new sum', LOAD_TIMEOUT_MS, async () => ((await trade.api.shiftWithNumber(longer.number))?.total === total ? true : undefined));
    const startedAt = performance.now();
    await trade.api.waitForCosts(longer.number);
    expect(performance.now() - startedAt).toBeLessThan(5_000);
    expect((await trade.kitchen.rows(shop.warehouse)).get(chicken.id)?.quantity).toBe('1015.85');
  });
});
