import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import type { SystemStatus } from './check-system.ts';
import { watchSystem } from './watch-system.ts';

const PAUSE_MS = 2_000;
const WORKING: SystemStatus = { state: 'working', databaseTime: '2026-12-24T09:15:30.123Z' };
const SERVER_DOWN: SystemStatus = { state: 'server-down' };

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

test('checks at once and then again after every pause', async () => {
  const seen: SystemStatus[] = [];
  const check = vi.fn<() => Promise<SystemStatus>>().mockResolvedValueOnce(SERVER_DOWN).mockResolvedValue(WORKING);

  const stop = watchSystem({ check, onStatus: (status) => seen.push(status), pauseMs: PAUSE_MS });
  await vi.advanceTimersByTimeAsync(0);
  expect(seen).toEqual([SERVER_DOWN]);

  await vi.advanceTimersByTimeAsync(PAUSE_MS);
  expect(seen).toEqual([SERVER_DOWN, WORKING]);
  stop();
});

test('waits for a slow answer instead of sending more requests', async () => {
  const check = vi.fn<() => Promise<SystemStatus>>(() => new Promise(() => {}));

  const stop = watchSystem({ check, onStatus: () => {}, pauseMs: PAUSE_MS });
  await vi.advanceTimersByTimeAsync(10 * PAUSE_MS);

  expect(check).toHaveBeenCalledTimes(1);
  stop();
});

test('after a stop it neither checks again nor reports an answer that was on its way', async () => {
  const seen: SystemStatus[] = [];
  const { promise, resolve } = Promise.withResolvers<SystemStatus>();
  const check = vi.fn<() => Promise<SystemStatus>>(() => promise);

  const stop = watchSystem({ check, onStatus: (status) => seen.push(status), pauseMs: PAUSE_MS });
  stop();
  resolve(WORKING);
  await vi.advanceTimersByTimeAsync(10 * PAUSE_MS);

  expect(seen).toEqual([]);
  expect(check).toHaveBeenCalledTimes(1);
});
