import { expect, test, vi } from 'vitest';

import { type Part, runParts } from './lifecycle.ts';

/** A system of fake parts that writes down what happens to it. */
function createSystem() {
  const events: string[] = [];
  const stopping = new AbortController();
  const hurry = new AbortController();
  const part = (name: string, overrides: Partial<Part> = {}): Part => ({
    name,
    start: async () => {
      events.push(`start ${name}`);
    },
    stop: async () => {
      events.push(`stop ${name}`);
    },
    ...overrides,
  });
  const run = (parts: Part[]) =>
    runParts(parts, {
      stopping: stopping.signal,
      hurry: hurry.signal,
      onReady: () => events.push('ready'),
      reportProblem: (message) => events.push(`problem: ${message}`),
    });
  return { events, stopping, hurry, part, run };
}

test('starts the parts one after another and stops them in the opposite order', async () => {
  const { events, stopping, part, run } = createSystem();

  const result = run([part('database'), part('server'), part('web')]);
  await vi.waitFor(() => expect(events).toContain('ready'));
  stopping.abort();

  expect(await result).toBe('stopped');
  expect(events).toEqual([
    'start database',
    'start server',
    'start web',
    'ready',
    'stop web',
    'stop server',
    'stop database',
  ]);
});

test('a part that cannot start stops the ones before it and itself, because it may be half started', async () => {
  const { events, part, run } = createSystem();
  const broken = part('server', { start: () => Promise.reject(new Error('port 14810 is taken')) });

  expect(await run([part('database'), broken, part('web')])).toBe('failed');

  expect(events).toEqual(['start database', 'problem: port 14810 is taken', 'stop server', 'stop database']);
});

test('a stop in the middle of a start interrupts it, starts nothing more and is not a failure', async () => {
  const { events, stopping, part, run } = createSystem();
  const slow = part('database', {
    start: ({ stopping: signal }) =>
      new Promise((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(new Error('interrupted')));
      }),
  });

  const result = run([slow, part('server')]);
  stopping.abort();

  expect(await result).toBe('stopped');
  expect(events).toEqual(['stop database']);
});

test('a stop that comes when a part has just become ready starts nothing more either', async () => {
  const { events, stopping, part, run } = createSystem();
  const last = part('database', {
    start: async () => {
      stopping.abort();
    },
  });

  expect(await run([last, part('server')])).toBe('stopped');

  expect(events).toEqual(['stop database']);
});

test('a part that ends by itself takes the whole system down', async () => {
  const { events, part, run } = createSystem();
  const { promise: ended, resolve: end } = Promise.withResolvers<string>();

  const result = run([part('database'), part('server', { ended }), part('web')]);
  await vi.waitFor(() => expect(events).toContain('ready'));
  end('server exited with code 1');

  expect(await result).toBe('failed');
  expect(events.slice(4)).toEqual([
    'problem: server exited with code 1',
    'stop web',
    'stop server',
    'stop database',
  ]);
});

test('a part that ends while the next one is starting is noticed at once', async () => {
  const { events, part, run } = createSystem();
  const ended = Promise.resolve('server exited with code 1');
  const neverReady = part('web', { start: () => new Promise(() => {}) });

  expect(await run([part('server', { ended }), neverReady])).toBe('failed');

  expect(events).toEqual(['start server', 'problem: server exited with code 1', 'stop web', 'stop server']);
});

test('a part that cannot stop does not keep the others running', async () => {
  const { events, stopping, part, run } = createSystem();
  const stubborn = part('web', { stop: () => Promise.reject(new Error('web does not stop')) });

  const result = run([part('database'), stubborn]);
  await vi.waitFor(() => expect(events).toContain('ready'));
  stopping.abort();

  expect(await result).toBe('unclean');
  expect(events.slice(-2)).toEqual(['problem: web does not stop', 'stop database']);
});

test('the second Ctrl+C reaches the part that is stopping', async () => {
  const { events, stopping, hurry, part, run } = createSystem();
  const slow = part('database', {
    stop: ({ hurry: signal }) =>
      new Promise((resolve) => {
        events.push('stopping slowly');
        signal.addEventListener('abort', () => resolve());
      }),
  });

  const result = run([slow]);
  await vi.waitFor(() => expect(events).toContain('ready'));
  stopping.abort();
  await vi.waitFor(() => expect(events).toContain('stopping slowly'));
  hurry.abort();

  expect(await result).toBe('stopped');
});
