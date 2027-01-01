import { docker } from '../../support/docker.js';
import { connectTill } from '../../support/exchange.js';
import { attachOutputOnFailure, test } from '../../support/fixtures.js';
import { FOR_SAUCE, Kitchen, SAUCE } from '../../support/kitchen-system.js';
import { findFreePort } from '../../support/ports.js';
import { CAESAR, expect, PASTA, PIZZA_WAREHOUSE, Trade } from '../../support/sales-system.js';
import { readerHeaders } from '../../support/sessions.js';
import { SmallIiko } from '../../support/small-iiko.js';
import { parseUtcTime, requestStatus } from '../../support/status-api.js';
import { documentLine, documentOf, minutesAgo, type Named } from '../../support/stock-api.js';
import { CHICKEN, StockSystem } from '../../support/stock-system.js';
import { cookingOf } from '../../support/kitchen-api.js';
import { type DevSystem, findFreePorts, START_TIMEOUT_MS, startSystem, STOP_TIMEOUT_MS } from '../../support/system.js';
import { momentOf, nextDay, tillDay } from '../../support/training-shifts.js';
import { rowsOf, salesReport } from '../../support/training-till.js';
import { waitFor } from '../../support/waiting.js';

/**
 * What a person does on the first day, in this order and with nothing but the defaults: `pnpm dev`, `pnpm group:create M`,
 * the stock, `pnpm till:sell 10`, `pnpm till:close`. Every scenario goes on from where the previous one has ended.
 */
const TRAINING_POLL_SECONDS = 15;
const REAL_POLL_SECONDS = 300;
const NEXT_POLL_TIMEOUT_MS = 25_000;
const DEFAULT_SHIFT = 241;
const DATABASE_ANSWER_MS = 5_000;
/** Neither a code of an error nor places in the program. */
const FOR_PROGRAMMERS = /ECONNREFUSED|TypeError|fetch failed|\n\s+at |node:internal/;

test.describe.configure({ mode: 'serial', timeout: 90_000 });

let system: DevSystem;
let trade: Trade;
let warehouse: Named;

test.beforeAll(async ({ checkout }) => {
  test.setTimeout(START_TIMEOUT_MS);
  const ports = await findFreePorts();
  system = await startSystem({ directory: checkout.directory, ports, environment: { TILL_POLL_SECONDS: undefined } });
  trade = new Trade(new Kitchen(new StockSystem(system, connectTill(ports, checkout.directory), {})));
});

test.afterEach(async ({}, testInfo) => {
  if (system) await attachOutputOnFailure(testInfo, system);
});

test.afterAll(() => system?.destroy());

test('RMS asks the training till every fifteen seconds', async () => {
  const { shifts } = trade.stock;
  const { lastSuccessAt, nextAttemptAt } = await shifts.waitForState('ok');
  const pause = (parseUtcTime(nextAttemptAt) - parseUtcTime(lastSuccessAt)) / 1000;
  expect(Math.abs(pause - TRAINING_POLL_SECONDS)).toBeLessThanOrEqual(1);

  const next = await waitFor('RMS asks once more', NEXT_POLL_TIMEOUT_MS, async () => {
    const { exchange } = await shifts.read();
    return exchange.lastSuccessAt === lastSuccessAt ? undefined : exchange.lastSuccessAt;
  });
  expect((parseUtcTime(next) - parseUtcTime(lastSuccessAt)) / 1000).toBeGreaterThan(TRAINING_POLL_SECONDS - 2);
});

test('the receipts of the shift that the till starts with were paid one after the other', async () => {
  const { till } = trade.stock;
  const [day, before] = [tillDay(-1), tillDay(-2)];
  await till.configure({ licensePlaces: 2 });
  const question = { groupBy: ['OpenDate.Typed', 'SessionNum', 'OrderNum', 'CloseTime'], aggregates: ['UniqOrderId'], from: before, to: nextDay(day) };
  const rows = await till.withPlace(async (token) => rowsOf(await till.reportSales(token, salesReport(question))));
  const { shifts } = await trade.stock.shifts.read();
  const [shift] = shifts;

  const times = rows.map((row) => momentOf(String(row['CloseTime'])));
  expect(rows.map((row) => row['SessionNum'])).toEqual(rows.map(() => DEFAULT_SHIFT));
  expect(new Set(times).size, 'twelve receipts, twelve times').toBe(12);
  expect(Math.min(...times)).toBeGreaterThan(parseUtcTime(shift?.openedAt));
  expect(Math.max(...times)).toBeLessThanOrEqual(parseUtcTime(shift?.closedAt));
});

test('a group that is created after the first shift was loaded: RMS finds out by itself what the dishes are', async () => {
  const before = await trade.api.waitForCosts(DEFAULT_SHIFT);
  expect(before.pointOfSale).toBeNull();
  expect(new Set(before.dishes.map(({ problem }) => problem))).toEqual(new Set(['unmatched']));

  const { exitCode, output } = await system.runCommand('group:create', 'M');
  expect(exitCode, output).toBe(0);

  const after = await waitFor('the dishes are matched', NEXT_POLL_TIMEOUT_MS, async () => {
    const shift = await trade.api.waitForCosts(DEFAULT_SHIFT);
    return shift.dishes.some(({ dish }) => dish !== null) && shift.dishes.some(({ problem }) => problem === 'no_price_yet') ? shift : undefined;
  });
  expect(after.pointOfSale).toEqual({ name: 'Касса на Речной', warehouseName: PIZZA_WAREHOUSE });
  const problems = new Map(after.dishes.map(({ dishCode, dish, problem }) => [dishCode, [dish?.name ?? null, problem]]));
  expect(problems.get(CAESAR.code), 'nobody has counted anything yet').toEqual([CAESAR.name, 'no_price_yet']);
  expect(problems.get(PASTA.code)).toEqual([PASTA.name, 'no_recipe']);
  for (const code of ['00015', '00031', '00044', '00102', '00105']) expect(problems.get(code), code).toEqual([null, 'unmatched']);
  expect(after.versions).toHaveLength(1);
  expect(await trade.api.correctionsOf(after.id)).toEqual([]);
  const { rows } = { rows: await trade.stock.api.wholeAuditLog() };
  expect(rows, 'neither the group nor the shift is a work of a person').toEqual([]);
});

test('`pnpm till:sell 10` sells ten Caesars after S1 and S2, and RMS counts them within a visit', async () => {
  const { stock, kitchen } = trade;
  const found = (await stock.api.warehouses()).find(({ name }) => name === PIZZA_WAREHOUSE);
  if (!found) throw new Error('Group M has its warehouses');
  warehouse = found;
  const [chicken, sauce] = [await stock.item(CHICKEN), await kitchen.preparationNamed(SAUCE)];
  const goods = await Promise.all(FOR_SAUCE.map(async ({ name, quantity, price }) => documentLine(await stock.item(name), quantity, price)));
  await stock.record('stocktake', documentOf(warehouse, [documentLine(chicken, '5', '340'), ...goods], { happenedAt: minutesAgo(30) }));
  await stock.record('goods_receipt', documentOf(warehouse, [documentLine(chicken, '9.5', '360')], { happenedAt: minutesAgo(20) }));
  const [recipe] = sauce.recipes;
  if (!recipe) throw new Error('The sauce has a recipe');
  const cooked = await kitchen.api.sendCooking(cookingOf(warehouse, { ...recipe, preparationId: sauce.id }, '2', { happenedAt: minutesAgo(10) }), await stock.user());
  expect(cooked.status).toBe(201);

  const { exitCode, output } = await system.runCommand('till:sell', '10');

  expect(exitCode, output).toBe(0);
  expect(output, 'what has been sold, for how much and where to look').toMatch(/Цезарь/);
  expect(output).toMatch(/(?<!\d)10(?!\d)/);
  expect(output.replaceAll(/\s/g, '')).toMatch(/4500/);
  expect(output).toMatch(/смен/i);
  expect(output).toMatch(/\/shifts|«Смены»/);
  const sold = await trade.api.waitForCosts(DEFAULT_SHIFT + 1);
  expect(sold).toMatchObject({ receiptCount: 1, total: '4500', closedAt: null, accountingDay: tillDay() });
  expect(sold.costing).toEqual({ state: 'calculated', cost: '619.6551724138', foodCost: '13.8', revenueWithoutCost: '0' });
  const rows = await kitchen.rows(warehouse);
  expect(rows.get(chicken.id)).toMatchObject({ quantity: '13', cost: '4590.3448275862' });
  expect(rows.get(sauce.id)).toMatchObject({ quantity: '1.7', cost: '510' });
});

test('another dish of the till by its code, and `pnpm till:close`', async () => {
  const sold = await system.runCommand('till:sell', '2', PASTA.code);
  expect(sold.exitCode, sold.output).toBe(0);
  expect(sold.output).toMatch(/карбонара/i);
  expect(sold.output.replaceAll(/\s/g, '')).toMatch(/1040/);

  const closed = await system.runCommand('till:close');
  expect(closed.exitCode, closed.output).toBe(0);
  expect(closed.output).toMatch(/закры/i);
  expect(closed.output).toMatch(/(?<!\d)242(?!\d)/);

  const shift = await trade.api.waitForCosts(DEFAULT_SHIFT + 1, ({ closedAt }) => closedAt !== null);
  expect(shift).toMatchObject({ receiptCount: 2, total: '5540' });
  expect(shift.costing).toMatchObject({ cost: '619.6551724138', revenueWithoutCost: '1040' });
  expect(shift.versions).toHaveLength(1);
});

test('the commands refuse in words what cannot be done, and nothing is sold', async () => {
  const wrong: Readonly<Record<string, readonly [string[], RegExp]>> = {
    'no number': [['till:sell'], /сколько|число|порци|till:sell/i],
    'a word in place of a number': [['till:sell', 'много'], /сколько|число|порци|till:sell/i],
    'nothing at all': [['till:sell', '0'], /сколько|число|порци|больше/i],
    'a dish that the till does not sell': [['till:sell', '1', '99999'], /99999|нет блюда|код/i],
    'no open shift': [['till:close'], /нет открытой|открытой смены|закрывать нечего/i],
  };
  for (const [what, [args, words]] of Object.entries(wrong)) {
    const { exitCode, output } = await system.runCommand(...args);
    expect.soft(exitCode, `${what}: ${output}`).not.toBe(0);
    expect.soft(output, what).toMatch(words);
    expect.soft(output, what).not.toMatch(FOR_PROGRAMMERS);
    expect.soft(output, what).not.toMatch(/not found/i);
  }
  const { till } = trade.stock;
  const question = { groupBy: ['SessionNum'], aggregates: ['UniqOrderId'], from: tillDay(), to: nextDay(tillDay()) };
  const rows = await till.withPlace(async (token) => rowsOf(await till.reportSales(token, salesReport(question))));
  expect(rows).toEqual([{ SessionNum: DEFAULT_SHIFT + 1, UniqOrderId: 2 }]);
});

test('a database that hangs: the new addresses say so within five seconds', async () => {
  const origin = `http://127.0.0.1:${system.ports.server}`;
  const { id } = await trade.api.waitForCosts(DEFAULT_SHIFT);
  // Before the database hangs: nobody could be signed in after.
  const headers = await readerHeaders(origin);
  docker('pause', system.databaseContainer);
  try {
    for (const path of [`/api/shifts/${id}`, '/api/dishes', '/api/shifts']) {
      const answer = await requestStatus(`${origin}${path}`, { headers });
      expect.soft(answer, path).toMatchObject({ status: 503, body: { error: 'database_unavailable' } });
      expect.soft(answer.durationMs, path).toBeLessThan(DATABASE_ANSWER_MS);
    }
  } finally {
    docker('unpause', system.databaseContainer);
  }
  await trade.api.waitForCosts(DEFAULT_SHIFT);
});

test('without a running till the commands say what to do', async () => {
  system.pressCtrlC();
  await system.waitForExit(STOP_TIMEOUT_MS);

  for (const args of [['till:sell', '10'], ['till:close']]) {
    const { exitCode, output } = await system.runCommand(...args);
    expect.soft(exitCode, output).not.toBe(0);
    expect.soft(output).toMatch(/касса/i);
    expect.soft(output, 'which command starts it').toMatch(/pnpm dev/);
    expect.soft(output).not.toMatch(FOR_PROGRAMMERS);
  }
});

test('a real till is asked every five minutes as before', async ({ launch }) => {
  test.setTimeout(START_TIMEOUT_MS);
  const access = { login: 'scenario', password: 'scenario-secret-8102' };
  const iiko = new SmallIiko(await findFreePort(), access);
  await iiko.open();
  try {
    const environment = { TILL_URL: iiko.url, TILL_LOGIN: access.login, TILL_PASSWORD: access.password, TILL_POLL_SECONDS: undefined };
    const own = await launch({ environment });
    await own.waitUntilReady();
    const { shifts } = new StockSystem(own, trade.stock.till, {});
    const { lastSuccessAt, nextAttemptAt } = await shifts.waitForState('ok');
    expect(Math.abs((parseUtcTime(nextAttemptAt) - parseUtcTime(lastSuccessAt)) / 1000 - REAL_POLL_SECONDS)).toBeLessThanOrEqual(1);
  } finally {
    await iiko.close();
  }
});
