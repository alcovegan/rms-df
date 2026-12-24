import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { keepAsking, type KeepAskingOptions, type WatchedPage } from './keep-asking.ts';

const PAUSE_MS = 3_000;

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

/** A page of the browser that a person can put away and take out again. */
class TestPage extends EventTarget implements WatchedPage {
  hidden = false;

  turn(hidden: boolean): void {
    this.hidden = hidden;
    this.dispatchEvent(new Event('visibilitychange'));
  }
}

async function start(changes: Partial<KeepAskingOptions<string>> = {}) {
  const page = new TestPage();
  const ask = vi.fn<() => Promise<string>>().mockResolvedValue('well');
  const onAnswer = vi.fn<(answer: string) => void>();
  const stop = keepAsking({ ask, onAnswer, pauseAfter: () => PAUSE_MS, page, ...changes });
  await vi.advanceTimersByTimeAsync(0);
  return { page, ask, onAnswer, stop };
}

test('the pause depends on the answer', async () => {
  const ask = vi.fn<() => Promise<string>>().mockResolvedValueOnce('well').mockResolvedValueOnce('failed').mockResolvedValue('well');
  const { stop } = await start({ ask, pauseAfter: (answer) => (answer === 'well' ? 10 * PAUSE_MS : PAUSE_MS) });

  await vi.advanceTimersByTimeAsync(10 * PAUSE_MS - 1);
  expect(ask).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1);
  expect(ask).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(PAUSE_MS);
  expect(ask).toHaveBeenCalledTimes(3);
  stop();
});

test('whoever takes the answer may stop the questions', async () => {
  const ask = vi.fn<() => Promise<string>>().mockResolvedValue('well');
  const stop = keepAsking({ ask, onAnswer: () => stop(), pauseAfter: () => PAUSE_MS });
  await vi.advanceTimersByTimeAsync(10 * PAUSE_MS);

  expect(ask).toHaveBeenCalledTimes(1);
});

describe('a page that nobody sees', () => {
  test('asks nothing, and asks at once when it is seen again', async () => {
    const { page, ask, stop } = await start();
    page.turn(true);
    await vi.advanceTimersByTimeAsync(10 * PAUSE_MS);
    expect(ask).toHaveBeenCalledTimes(1);

    page.turn(false);
    expect(ask).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(PAUSE_MS);
    expect(ask, 'and then goes on as before').toHaveBeenCalledTimes(3);
    stop();
  });

  test('takes an answer that was on its way, but asks no more after it', async () => {
    const { promise, resolve } = Promise.withResolvers<string>();
    const ask = vi.fn<() => Promise<string>>(() => promise);
    const { page, onAnswer, stop } = await start({ ask });
    page.turn(true);
    resolve('well');
    await vi.advanceTimersByTimeAsync(10 * PAUSE_MS);

    expect(onAnswer).toHaveBeenCalledExactlyOnceWith('well');
    expect(ask).toHaveBeenCalledTimes(1);
    stop();
  });

  test('is seen again before an old answer has come: asks once more right after it, not twice at a time', async () => {
    const { promise, resolve } = Promise.withResolvers<string>();
    const ask = vi.fn<() => Promise<string>>().mockReturnValueOnce(promise).mockResolvedValue('well');
    const { page, stop } = await start({ ask });
    page.turn(true);
    page.turn(false);
    expect(ask).toHaveBeenCalledTimes(1);

    resolve('old');
    await vi.advanceTimersByTimeAsync(0);
    expect(ask).toHaveBeenCalledTimes(2);
    stop();
  });

  test('after a stop it does not matter any more whether somebody sees it', async () => {
    const { page, ask, stop } = await start();
    stop();
    page.turn(true);
    page.turn(false);
    await vi.advanceTimersByTimeAsync(10 * PAUSE_MS);

    expect(ask).toHaveBeenCalledTimes(1);
  });
});
