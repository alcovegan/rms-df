import { moveTimeBack } from '../../support/database.js';
import { connectTill, fastExchange } from '../../support/exchange.js';
import { attachOutputOnFailure, expect, test } from '../../support/fixtures.js';
import type { Mapping } from '../../support/json.js';
import { findFreePort, listenersOf } from '../../support/ports.js';
import { processesWithEnvironment, sendSignal } from '../../support/processes.js';
import { ShiftsApi } from '../../support/shifts-api.js';
import { daysCovered, type IikoShift, type Question, SmallIiko } from '../../support/small-iiko.js';
import { parseUtcTime } from '../../support/status-api.js';
import { type DevSystem, findFreePorts, START_TIMEOUT_MS, startSystem, STOP_TIMEOUT_MS } from '../../support/system.js';
import { TillLine } from '../../support/till-line.js';
import { rowsOf, salesReport, TrainingTill } from '../../support/training-till.js';
import { line, momentOf, plainAmount, receipt, tillDay, trainingShift } from '../../support/training-shifts.js';
import { waitFor } from '../../support/waiting.js';

/**
 * One RMS from its first load through kill -9 and a month without it to an orderly stop. Every scenario goes on from
 * where the previous one has ended. "pnpm dev" stops its own till together with the server, so here RMS works with a
 * small iiko of the scenario, which goes on as a real one would.
 */
const RESPONSE_DELAY_MS = 1_500;
const TIMEOUT_MS = 30_000;
const MAX_DAYS_PER_QUESTION = 28;
const FIRST_LOAD_DAYS = 56;
const USUAL_DAYS = 7;
const DAYS_WITHOUT_RMS = 30;
/** RMS lives in another time zone and may ask for a day more on both sides. */
const SPARE_DAYS = 2;
const FORGOTTEN_DAYS_AGO = 40;
const NEWEST_SHIFTS = 100;
const TIME_ZONE = { name: 'Asia/Vladivostok', offset: '+10:00' };
const ACCESS = { login: 'scenario', password: 'scenario-secret-7301' };

test.describe.configure({ mode: 'serial', timeout: 90_000 });

let system: DevSystem;
/** The killed one. Its data go on in the next one, so it is cleaned up only at the end. */
let earlierSystem: DevSystem | undefined;
let iiko: SmallIiko;
let tillLine: TillLine;
let api: ShiftsApi;
/** RMS and the scenario are two clients of the same iiko. */
let client: TrainingTill;
let environment: Record<string, string>;
let firstSales: Mapping[] = [];

const dayAgo = (daysAgo: number, changes: Partial<IikoShift> = {}) => {
  const shift = trainingShift({ accountingDay: tillDay(-daysAgo) });
  return { ...shift, ...changes, number: shift.number };
};
const beforeFirstLoad = dayAgo(FIRST_LOAD_DAYS + 14);
const oldest = dayAgo(FIRST_LOAD_DAYS - 1);
const middle = dayAgo(27);
const yesterday = dayAgo(1);
const forgotten = dayAgo(FORGOTTEN_DAYS_AGO, { closedAt: null });

test.beforeAll(async ({ checkout }) => {
  test.setTimeout(START_TIMEOUT_MS);
  iiko = new SmallIiko(await findFreePort(), ACCESS);
  await iiko.open();
  iiko.put(beforeFirstLoad, oldest, middle, yesterday, forgotten);
  client = new TrainingTill(iiko.url, ACCESS);
  tillLine = new TillLine(await findFreePort(), iiko.url);
  await tillLine.connect();
  environment = { ...fastExchange(tillLine, ACCESS), TILL_TIME_ZONE: TIME_ZONE.name };
  const ports = await findFreePorts();
  api = new ShiftsApi(ports.server);
  system = await startSystem({ directory: checkout.directory, ports, environment });
});

test.afterEach(async ({}, testInfo) => {
  if (system) await attachOutputOnFailure(testInfo, system);
});

test.afterAll(async () => {
  system?.destroy();
  earlierSystem?.destroy();
  await tillLine?.cut();
  await iiko?.close();
});

/** The training till that belongs to the system. Nobody uses it here. */
async function readSalesOfOwnTill(directory: string): Promise<Mapping[]> {
  const till = connectTill(system.ports, directory);
  const groupBy = ['SessionNum', 'OrderNum', 'DishCode', 'DishName'];
  const aggregates = ['UniqOrderId', 'DishAmountInt', 'DishDiscountSumInt'];
  const report = salesReport({ groupBy, aggregates, from: tillDay(-2), to: tillDay(1) });
  return till.withPlace(async (token) => rowsOf(await till.reportSales(token, report)));
}

function earliestDay(questions: readonly Question[]): string {
  return questions.map(({ firstDay }) => firstDay).toSorted()[0] ?? 'no question';
}

function expectShortQuestions(questions: readonly Question[]): void {
  expect(questions.filter((question) => daysCovered(question) > MAX_DAYS_PER_QUESTION)).toEqual([]);
}

/** The questions began with the given number of days ago, neither much earlier nor later. */
function expectToReachBack(questions: readonly Question[], days: number): void {
  for (const errand of ['shifts', 'sales'] as const) {
    const earliest = earliestDay(questions.filter((question) => question.errand === errand));
    expect(earliest <= tillDay(-days + 1), `${errand} from ${earliest}, ${days} days are needed`).toBe(true);
    expect(earliest >= tillDay(-days - SPARE_DAYS), `${errand} from ${earliest}, ${days} days are enough`).toBe(true);
  }
}

/** Questions of the polls that have begun after the call. */
async function recordPolls(count: number): Promise<Question[]> {
  const start = iiko.visits;
  await waitFor(`${count} more polls`, TIMEOUT_MS, () =>
    iiko.questions.some(({ visit }) => visit > start + count) ? true : undefined,
  );
  return iiko.questions.filter(({ visit }) => visit > start && visit <= start + count);
}

async function waitForMiddleOfPoll(): Promise<void> {
  // From the first question of a poll, so that the rest of it is still ahead.
  await waitFor('RMS waits for the list of shifts', TIMEOUT_MS, () =>
    tillLine.underWay('shifts').length > 0 ? true : undefined,
  );
}

test('the first load takes the last 56 days in one visit, not more than 28 days per question', async () => {
  for (const { number, accountingDay } of [oldest, middle, yesterday]) {
    const shown = await api.waitForShift(number);
    expect(shown).toMatchObject({ accountingDay, receiptCount: 2 });
    expect(plainAmount(shown.total)).toBe('1500.5');
  }
  expect(await api.waitForShift(forgotten.number)).toMatchObject({ closedAt: null, receiptCount: 2 });
  expect(await api.shiftsWithNumber(beforeFirstLoad.number)).toEqual([]);
  const [shown] = await api.shiftsWithNumber(yesterday.number);
  expect(parseUtcTime(shown?.openedAt), 'TILL_TIME_ZONE is the zone of the till').toBe(
    momentOf(yesterday.openedAt, TIME_ZONE.offset),
  );

  const [first] = iiko.questions;
  const firstVisit = iiko.questions.filter(({ visit }) => visit === first?.visit);
  expectShortQuestions(firstVisit);
  expectToReachBack(firstVisit, FIRST_LOAD_DAYS);
  expect(tillLine.records.filter(({ atOnce }) => atOnce > 1), 'the questions follow one another').toEqual([]);
});

test('later polls ask about the last week, and about a forgotten open shift only around its day', async () => {
  const questions = await recordPolls(2);

  expectShortQuestions(questions);
  const forgottenDay = tillDay(-FORGOTTEN_DAYS_AGO);
  for (const errand of ['shifts', 'sales'] as const) {
    const visit = questions.filter((question) => question.errand === errand && question.visit === questions[0]?.visit);
    const isAbout = ({ firstDay, lastDay }: Question) => firstDay <= forgottenDay && forgottenDay <= lastDay;
    const narrow = visit.filter(isAbout);
    expect(narrow, `${errand} of the forgotten shift`).not.toEqual([]);
    for (const question of narrow) expect(daysCovered(question)).toBeLessThanOrEqual(USUAL_DAYS);
    const [firstOther = ''] = visit.filter((question) => !isAbout(question)).map(({ firstDay }) => firstDay).toSorted();
    expect(firstOther >= tillDay(-USUAL_DAYS - SPARE_DAYS), `the usual period of ${errand} begins on ${firstOther}`).toBe(true);
  }
});

test('a shift that was open for more than a week closes, and RMS notices it with all its sales', async () => {
  const closed = {
    ...forgotten,
    closedAt: `${tillDay(-1)}T21:00:00`,
    receipts: [...forgotten.receipts, receipt(3, line('Банкет', '5000'))],
  };
  iiko.put(oldest, middle, yesterday, closed);

  const shown = await api.waitForShift(forgotten.number, 'is closed', ({ closedAt }) => closedAt !== null);

  expect(shown.receiptCount).toBe(3);
  expect(plainAmount(shown.total)).toBe('6500.5');
  await api.waitForSuccesses();
  expectToReachBack(await recordPolls(1), USUAL_DAYS);
});

test('only the server gets the password of the till', async () => {
  const holders = new Set(processesWithEnvironment('TILL_PASSWORD', ACCESS.password).map(({ pid }) => pid));
  const { server, web, till } = system.ports;
  const holdsPassword = async (port: number) => (await listenersOf(port)).map((pid) => holders.has(pid));

  expect(await holdsPassword(server)).toEqual([true]);
  expect(await holdsPassword(web), 'the web interface').toEqual([false]);
  expect(await holdsPassword(till), 'the training till').toEqual([false]);
});

test('killed with -9 in the middle of a poll and off for a month, RMS gets its only place back and catches up', async ({
  checkout,
}) => {
  test.setTimeout(START_TIMEOUT_MS);
  firstSales = await readSalesOfOwnTill(checkout.directory);
  iiko.behave({ responseDelayMs: RESPONSE_DELAY_MS });
  await waitForMiddleOfPoll();
  // What the database remembers is the only trace of a month without RMS.
  const { lastSuccessAt } = (await api.read()).exchange;
  moveTimeBack(system.databaseContainer, lastSuccessAt ?? '', DAYS_WITHOUT_RMS);
  for (const pid of await listenersOf(system.ports.server)) sendSignal(pid, 'SIGKILL');
  await system.waitForExit(STOP_TIMEOUT_MS);
  expect(await client.tryToTakePlace(), 'the dead RMS still holds the only place').toBeUndefined();

  const missed = [DAYS_WITHOUT_RMS + 5, 20, 9].map((daysAgo) => dayAgo(daysAgo));
  iiko.put(...missed, yesterday);
  iiko.behave({ responseDelayMs: 0 });
  // A question of the dead RMS may still be in the queue of iiko.
  const visitsBefore = iiko.visits;
  const { project, ports } = system;
  earlierSystem = system;
  system = await startSystem({ directory: checkout.directory, ports, project, environment });

  await api.waitForState('ok');
  for (const { number, accountingDay } of missed) {
    expect(await api.waitForShift(number)).toMatchObject({ accountingDay, receiptCount: 2 });
  }
  expect(await api.shiftsWithNumber(yesterday.number), 'nothing is doubled').toHaveLength(1);
  const firstVisit = iiko.questions.filter(({ visit }) => visit === visitsBefore + 1);
  expectShortQuestions(firstVisit);
  expectToReachBack(firstVisit, DAYS_WITHOUT_RMS + USUAL_DAYS);

  expect(firstSales).not.toEqual([]);
  expect(await readSalesOfOwnTill(checkout.directory), 'every training till starts with the same sales').toEqual(firstSales);
});

test('the API returns the 100 newest shifts', async () => {
  const perDay = 20;
  const many = Array.from({ length: NEWEST_SHIFTS + perDay }, (_, index) => {
    const day = tillDay(-1 - Math.floor(index / perDay));
    const minute = String(index % perDay).padStart(2, '0');
    return dayAgo(1, { accountingDay: day, openedAt: `${day}T12:${minute}:00`, closedAt: `${day}T13:00:00` });
  });
  iiko.put(...many);
  await api.waitForShift(many.at(-1 - 2 * perDay)?.number ?? 0, 'is among the newest');
  await api.waitForSuccesses();

  const { shifts } = await api.read();

  const newest = many.toSorted((one, other) => other.openedAt.localeCompare(one.openedAt)).map(({ number }) => number);
  expect(shifts).toHaveLength(NEWEST_SHIFTS);
  const known = shifts.map(({ number }) => number).filter((number) => newest.includes(number));
  expect(known, 'the newest without a gap').toEqual(newest.slice(0, known.length));
  // Yesterday had one more shift, and there may be other old ones between the last of them.
  expect(known.length).toBeGreaterThanOrEqual(NEWEST_SHIFTS - 5);
});

test('RMS stopped in the middle of a poll gives its place back', async () => {
  iiko.put(yesterday);
  iiko.behave({ responseDelayMs: RESPONSE_DELAY_MS });
  await waitForMiddleOfPoll();

  system.terminate();
  await system.waitForExit(STOP_TIMEOUT_MS);

  const token = await client.tryToTakePlace();
  expect(token, 'the only place is free').toBeDefined();
  await client.logOut(token ?? '');
});
