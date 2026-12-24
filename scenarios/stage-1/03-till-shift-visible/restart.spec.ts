import { connectTill, fastExchange } from '../../support/exchange.js';
import { allowStarts, expect, shareSystem, test } from '../../support/fixtures.js';
import type { Mapping } from '../../support/json.js';
import { findFreePort, listenersOf } from '../../support/ports.js';
import { sendSignal } from '../../support/processes.js';
import { ShiftsApi, type ShownShift } from '../../support/shifts-api.js';
import { parseUtcTime } from '../../support/status-api.js';
import { STOP_TIMEOUT_MS } from '../../support/system.js';
import { TillLine } from '../../support/till-line.js';
import { DEFAULT_TILL_SETTINGS, rowsOf, salesReport, type TrainingTill } from '../../support/training-till.js';
import { momentOf, plainAmount, tillDay, trainingShift } from '../../support/training-shifts.js';
import { waitFor } from '../../support/waiting.js';

/**
 * RMS ends in the middle of a poll while it holds the only place of the till. "pnpm dev" stops its own till together
 * with the server, and the taken place would be forgotten. So here RMS works with the till of a second system, which
 * goes on, as a real iiko would.
 */
const RESPONSE_DELAY_MS = 800;
const POLL_TIMEOUT_MS = 30_000;

test.describe.configure({ mode: 'default' });

const neighbour = shareSystem();
let till: TrainingTill;
let openedLine: TillLine | undefined;
let firstSales: Mapping[] = [];

test.beforeAll(async ({ checkout }) => {
  till = connectTill(neighbour().ports, checkout.directory);
  await till.waitForFirstPollOfRms();
  firstSales = await readSales(till);
  openedLine = new TillLine(await findFreePort(), till.url);
  await openedLine.connect();
});

test.beforeEach(() => till.configure({ ...DEFAULT_TILL_SETTINGS, responseDelayMs: RESPONSE_DELAY_MS }));

test.afterAll(() => openedLine?.cut());

function tillLine(): TillLine {
  if (!openedLine) throw new Error('There is no line to the till');
  return openedLine;
}

/** All sales of the last days without their day, which moves on at midnight. */
async function readSales(source: TrainingTill): Promise<Mapping[]> {
  const groupBy = ['SessionNum', 'OrderNum', 'DishCode', 'DishName'];
  const aggregates = ['UniqOrderId', 'DishAmountInt', 'DishDiscountSumInt'];
  const report = salesReport({ groupBy, aggregates, from: tillDay(-2), to: tillDay(1) });
  return source.withPlace(async (token) => rowsOf(await source.reportSales(token, report)));
}

async function waitForMiddleOfPoll(): Promise<void> {
  await waitFor('RMS waits for an answer of the till', POLL_TIMEOUT_MS, () =>
    tillLine().underWay('shifts', 'sales').length > 0 ? true : undefined,
  );
}

test('RMS killed with -9 in the middle of a poll gets its own place back, though there is only one', async ({ launch }) => {
  allowStarts(2);
  const shift = trainingShift();
  await till.putShifts(shift);
  const environment = { ...fastExchange(tillLine()), TILL_TIME_ZONE: 'Asia/Vladivostok' };
  const system = await launch({ environment });
  await system.waitUntilReady();
  const api = new ShiftsApi(system.ports.server);
  const before = await api.waitForShift(shift.number);
  expect(parseUtcTime(before.openedAt), 'TILL_TIME_ZONE is the zone of the till').toBe(momentOf(shift.openedAt, '+10:00'));

  await waitForMiddleOfPoll();
  for (const pid of await listenersOf(system.ports.server)) sendSignal(pid, 'SIGKILL');
  await system.waitForExit(STOP_TIMEOUT_MS);
  expect(await till.tryToTakePlace(), 'the dead RMS still holds the only place').toBeUndefined();

  const restarted = await launch({ project: system.project, ports: system.ports, environment });
  await restarted.waitUntilReady();

  await api.waitForState('ok');
  await api.waitForSuccesses();
  const after: ShownShift[] = await api.shiftsWithNumber(shift.number);
  expect(after).toEqual([before]);
  expect(plainAmount(before.total)).toBe('1500.5');
});

test('RMS stopped in the middle of a poll gives its place back', async ({
  launch,
  checkout,
}) => {
  allowStarts(1);
  const system = await launch({ environment: fastExchange(tillLine()) });
  await system.waitUntilReady();
  expect(firstSales).not.toEqual([]);
  // Its own till, which nobody uses here.
  const ownSales = await readSales(connectTill(system.ports, checkout.directory));
  expect(ownSales, 'every training till starts with the same sales').toEqual(firstSales);
  await waitForMiddleOfPoll();

  system.terminate();
  await system.waitForExit(STOP_TIMEOUT_MS);

  const token = await till.tryToTakePlace();
  expect(token, 'the only place is free').toBeDefined();
  await till.logOut(token ?? '');
});
