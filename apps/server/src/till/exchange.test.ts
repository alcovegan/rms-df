import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { type Exchange, type ShiftStore, startExchange } from './exchange.ts';
import { type Till, type TillAnswer, TillFailure, type TillShift } from './till.ts';

const VISITOR_ID = '7e0ad4c3-6fd1-4b0f-9b1a-5a3a1a3c9f10';
const STARTED_AT = new Date('2026-12-24T09:00:00.000Z');
const POLL_SECONDS = 300;
const RETRY_SECONDS = 60;
const SHIFT: TillShift = {
  tillShiftId: 'one',
  number: 17,
  accountingDay: null,
  openedAt: '2026-12-24T06:00:00.000Z',
  closedAt: null,
  receiptCount: 0,
  saleLines: [],
  declaredTotal: null,
};
const ANSWER: TillAnswer = { shifts: [SHIFT], refusedShifts: [], leftovers: [] };

let exchange: Exchange | undefined;

beforeEach(() => {
  vi.useFakeTimers({ now: STARTED_AT });
});
afterEach(async () => {
  await exchange?.stop();
  exchange = undefined;
  vi.useRealTimers();
});

const inSeconds = (seconds: number) => new Date(STARTED_AT.getTime() + seconds * 1_000).toISOString();

type Visit = Till['readShifts'];
/** Ends only when it is told to stop. */
const HANGING: Visit = ({ stopping }) =>
  new Promise((_resolve, reject) => {
    stopping.addEventListener('abort', () => reject(new Error('stopped')));
  });

function setUp(visit: Visit = async () => ANSWER, store: Partial<ShiftStore> = {}) {
  const readShifts = vi.fn<Visit>(visit);
  const save = vi.fn<ShiftStore['save']>(async () => ({ savedAt: new Date().toISOString(), changedShifts: 0, refusedShifts: [] }));
  const readMemory: ShiftStore['readMemory'] = async () => ({ visitorId: VISITOR_ID, lastSuccessAt: undefined, openShifts: [] });
  const log = { info: vi.fn<() => void>(), warn: vi.fn<() => void>(), error: vi.fn<() => void>() };
  exchange = startExchange({
    till: { readShifts },
    store: { readMemory, save, ...store },
    pollSeconds: POLL_SECONDS,
    retrySeconds: RETRY_SECONDS,
    log,
  });
  return { exchange, readShifts, save, log };
}

test('before the first answer nobody knows anything', () => {
  const { exchange: started } = setUp(HANGING);

  expect(started.report).toEqual({ state: 'waiting', lastSuccessAt: undefined, nextAttemptAt: null });
});

test('asks at once and saves what it has got', async () => {
  const { exchange: started, readShifts, save } = setUp();
  await vi.advanceTimersByTimeAsync(0);

  expect(readShifts).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ visitorId: VISITOR_ID }));
  expect(save).toHaveBeenCalledExactlyOnceWith(ANSWER);
  expect(started.report).toEqual({ state: 'ok', lastSuccessAt: inSeconds(0), nextAttemptAt: inSeconds(POLL_SECONDS) });
});

test('asks again after every pause', async () => {
  const { readShifts } = setUp();

  await vi.advanceTimersByTimeAsync(POLL_SECONDS * 1_000 - 1);
  expect(readShifts).toHaveBeenCalledTimes(1);

  await vi.advanceTimersByTimeAsync(1);
  expect(readShifts).toHaveBeenCalledTimes(2);
});

test('a visit that lasts longer than the pause is never overtaken by the next one', async () => {
  const { readShifts } = setUp(HANGING);

  await vi.advanceTimersByTimeAsync(10 * POLL_SECONDS * 1_000);

  expect(readShifts).toHaveBeenCalledTimes(1);
});

test('a failure is told by its name, the next attempt comes sooner, and then all is well again', async () => {
  const { exchange: started, readShifts, save, log } = setUp();
  readShifts.mockRejectedValueOnce(new TillFailure('no_free_place', 'no place'));
  await vi.advanceTimersByTimeAsync(0);

  expect(log.warn).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ problem: 'no_free_place', reason: 'no place' }),
    expect.any(String),
  );

  expect(started.report).toEqual({
    state: 'no_free_place',
    lastSuccessAt: undefined,
    nextAttemptAt: inSeconds(RETRY_SECONDS),
  });
  expect(save).not.toHaveBeenCalled();

  await vi.advanceTimersByTimeAsync(RETRY_SECONDS * 1_000);
  expect(started.report).toMatchObject({ state: 'ok', lastSuccessAt: inSeconds(RETRY_SECONDS) });
});

test('a failure does not forget when the last success was', async () => {
  const { exchange: started, readShifts } = setUp();
  await vi.advanceTimersByTimeAsync(0);
  readShifts.mockRejectedValueOnce(new TillFailure('till_unavailable', 'gone'));

  await vi.advanceTimersByTimeAsync(POLL_SECONDS * 1_000);

  expect(started.report).toMatchObject({ state: 'till_unavailable', lastSuccessAt: inSeconds(0) });
});

test('shifts that could not be written: RMS says so, tries again and then all is well', async () => {
  const save = vi
    .fn<ShiftStore['save']>()
    .mockRejectedValueOnce(new Error('Connection terminated'))
    .mockResolvedValue({ savedAt: inSeconds(RETRY_SECONDS), changedShifts: 1, refusedShifts: [] });
  const { exchange: started, log } = setUp(undefined, { save });
  await vi.advanceTimersByTimeAsync(0);

  expect(started.report).toMatchObject({ state: 'not_saved', nextAttemptAt: inSeconds(RETRY_SECONDS) });
  expect(log.error).toHaveBeenCalledOnce();

  await vi.advanceTimersByTimeAsync(RETRY_SECONDS * 1_000);
  expect(started.report.state).toBe('ok');
});

test('without a database the till is left alone, and RMS does not claim that it has answered', async () => {
  const { exchange: started, readShifts, log } = setUp(undefined, { readMemory: () => Promise.reject(new Error('down')) });

  await vi.advanceTimersByTimeAsync(0);

  expect(readShifts).not.toHaveBeenCalled();
  expect(started.report).toEqual({ state: 'waiting', lastSuccessAt: undefined, nextAttemptAt: inSeconds(RETRY_SECONDS) });
  expect(log.error).toHaveBeenCalledOnce();
});

test('asks from the last success on, and about the shifts that are still open', async () => {
  const lastSuccessAt = '2026-12-10T09:00:00.000Z';
  const openShifts = ['2026-11-01T07:00:00.000Z'];
  const { readShifts } = setUp(undefined, { readMemory: async () => ({ visitorId: VISITOR_ID, lastSuccessAt, openShifts }) });

  await vi.advanceTimersByTimeAsync(0);

  expect(readShifts).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ since: '2026-12-03T09:00:00.000Z', openShifts }),
  );
});

test.each([
  ['the till contradicts itself about a shift', { ...ANSWER, refusedShifts: [18] }, [], [18]],
  ['the sales of a shift have vanished', ANSWER, [17], [17]],
])('%s: the others are saved, the state tells it and the log names the shift', async (_what, answer, vanished, numbers) => {
  const save = vi.fn<ShiftStore['save']>(async () => ({ savedAt: inSeconds(0), changedShifts: 1, refusedShifts: vanished }));
  const { exchange: started, log } = setUp(async () => answer, { save });
  await vi.advanceTimersByTimeAsync(0);

  expect(save).toHaveBeenCalledExactlyOnceWith(answer);
  // Not a success: the next period must begin where this shift is still in it.
  expect(started.report).toEqual({
    state: 'till_answer_wrong',
    lastSuccessAt: undefined,
    nextAttemptAt: inSeconds(RETRY_SECONDS),
  });
  expect(log.warn).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ shifts: numbers }), expect.any(String));
});

test('sales that fit no shift are told in the log and stop nothing', async () => {
  const leftovers = [{ shiftNumber: null, accountingDay: '2026-12-23', lines: 3 }];
  const { exchange: started, log } = setUp(async () => ({ ...ANSWER, leftovers }));
  await vi.advanceTimersByTimeAsync(0);

  expect(started.report.state).toBe('ok');
  expect(log.warn).toHaveBeenCalledExactlyOnceWith({ leftovers }, expect.any(String));
});

test('after the computer has slept through the pause it does not wait for the rest of it', async () => {
  const { readShifts } = setUp();
  await vi.advanceTimersByTimeAsync(10_000);

  vi.setSystemTime(new Date(STARTED_AT.getTime() + 3_600_000));
  await vi.advanceTimersByTimeAsync(10_000);

  expect(readShifts).toHaveBeenCalledTimes(2);
});

test('a stop tells the visit to end and waits until it has said goodbye', async () => {
  const { promise: goodbye, resolve: sayGoodbye } = Promise.withResolvers<void>();
  const { exchange: started, save, log } = setUp(async ({ stopping }) => {
    await new Promise((resolve) => stopping.addEventListener('abort', resolve));
    await goodbye;
    throw new Error('stopped');
  });
  await vi.advanceTimersByTimeAsync(0);
  const onStopped = vi.fn<() => void>();

  void started.stop().then(onStopped);
  await vi.advanceTimersByTimeAsync(1_000);
  expect(onStopped).not.toHaveBeenCalled();

  sayGoodbye();
  await vi.advanceTimersByTimeAsync(0);
  expect(onStopped).toHaveBeenCalled();
  expect(save).not.toHaveBeenCalled();
  expect(log.error).not.toHaveBeenCalled();
});

test('a stop between two visits is immediate and final', async () => {
  const { exchange: started, readShifts } = setUp();
  await vi.advanceTimersByTimeAsync(1_000);

  await started.stop();
  await vi.advanceTimersByTimeAsync(10 * POLL_SECONDS * 1_000);

  expect(readShifts).toHaveBeenCalledTimes(1);
});
