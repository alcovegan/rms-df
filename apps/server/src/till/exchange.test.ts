import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { type Exchange, type ShiftStore, startExchange } from './exchange.ts';
import { type Till, TillFailure, type TillShift } from './till.ts';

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
};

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

type Visit = Till['readRecentShifts'];
/** Ends only when it is told to stop. */
const HANGING: Visit = ({ stopping }) =>
  new Promise((_resolve, reject) => {
    stopping.addEventListener('abort', () => reject(new Error('stopped')));
  });

function setUp(visit: Visit = async () => [SHIFT], store: Partial<ShiftStore> = {}) {
  const readRecentShifts = vi.fn<Visit>(visit);
  const save = vi.fn<ShiftStore['save']>(async () => ({ savedAt: new Date().toISOString(), newVersions: 0 }));
  const log = { info: vi.fn<() => void>(), warn: vi.fn<() => void>(), error: vi.fn<() => void>() };
  exchange = startExchange({
    till: { readRecentShifts },
    store: { readVisitorId: async () => VISITOR_ID, save, ...store },
    pollSeconds: POLL_SECONDS,
    retrySeconds: RETRY_SECONDS,
    log,
  });
  return { exchange, readRecentShifts, save, log };
}

test('before the first answer nobody knows anything', () => {
  const { exchange: started } = setUp(HANGING);

  expect(started.report).toEqual({ state: 'waiting', lastSuccessAt: undefined, nextAttemptAt: null });
});

test('asks at once and saves what it has got', async () => {
  const { exchange: started, readRecentShifts, save } = setUp();
  await vi.advanceTimersByTimeAsync(0);

  expect(readRecentShifts).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ visitorId: VISITOR_ID }));
  expect(save).toHaveBeenCalledExactlyOnceWith([SHIFT]);
  expect(started.report).toEqual({ state: 'ok', lastSuccessAt: inSeconds(0), nextAttemptAt: inSeconds(POLL_SECONDS) });
});

test('asks again after every pause', async () => {
  const { readRecentShifts } = setUp();

  await vi.advanceTimersByTimeAsync(POLL_SECONDS * 1_000 - 1);
  expect(readRecentShifts).toHaveBeenCalledTimes(1);

  await vi.advanceTimersByTimeAsync(1);
  expect(readRecentShifts).toHaveBeenCalledTimes(2);
});

test('a visit that lasts longer than the pause is never overtaken by the next one', async () => {
  const { readRecentShifts } = setUp(HANGING);

  await vi.advanceTimersByTimeAsync(10 * POLL_SECONDS * 1_000);

  expect(readRecentShifts).toHaveBeenCalledTimes(1);
});

test('a failure is told by its name, the next attempt comes sooner, and then all is well again', async () => {
  const { exchange: started, readRecentShifts, save } = setUp();
  readRecentShifts.mockRejectedValueOnce(new TillFailure('no_free_place', 'no place'));
  await vi.advanceTimersByTimeAsync(0);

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
  const { exchange: started, readRecentShifts } = setUp();
  await vi.advanceTimersByTimeAsync(0);
  readRecentShifts.mockRejectedValueOnce(new TillFailure('till_unavailable', 'gone'));

  await vi.advanceTimersByTimeAsync(POLL_SECONDS * 1_000);

  expect(started.report).toMatchObject({ state: 'till_unavailable', lastSuccessAt: inSeconds(0) });
});

test('a database that is down says nothing about the till: its state stays, the attempt is repeated', async () => {
  const save = vi
    .fn<ShiftStore['save']>()
    .mockRejectedValueOnce(new Error('Connection terminated'))
    .mockResolvedValue({ savedAt: inSeconds(RETRY_SECONDS), newVersions: 1 });
  const { exchange: started, log } = setUp(undefined, { save });
  await vi.advanceTimersByTimeAsync(0);

  expect(started.report).toMatchObject({ state: 'waiting', nextAttemptAt: inSeconds(RETRY_SECONDS) });
  expect(log.error).toHaveBeenCalledOnce();

  await vi.advanceTimersByTimeAsync(RETRY_SECONDS * 1_000);
  expect(started.report.state).toBe('ok');
});

test('without a database the till is left alone', async () => {
  const { readRecentShifts } = setUp(undefined, { readVisitorId: () => Promise.reject(new Error('down')) });

  await vi.advanceTimersByTimeAsync(0);

  expect(readRecentShifts).not.toHaveBeenCalled();
});

test('after the computer has slept through the pause it does not wait for the rest of it', async () => {
  const { readRecentShifts } = setUp();
  await vi.advanceTimersByTimeAsync(10_000);

  vi.setSystemTime(new Date(STARTED_AT.getTime() + 3_600_000));
  await vi.advanceTimersByTimeAsync(10_000);

  expect(readRecentShifts).toHaveBeenCalledTimes(2);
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
  const { exchange: started, readRecentShifts } = setUp();
  await vi.advanceTimersByTimeAsync(1_000);

  await started.stop();
  await vi.advanceTimersByTimeAsync(10 * POLL_SECONDS * 1_000);

  expect(readRecentShifts).toHaveBeenCalledTimes(1);
});
