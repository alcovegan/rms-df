import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { type CostingStore, type Place, startWriteOff, type WriteOff } from './write-off.ts';

const IDLE_SECONDS = 15;

let writeOff: WriteOff | undefined;

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(async () => {
  const stopped = writeOff?.stop();
  await vi.advanceTimersByTimeAsync(60_000);
  await stopped;
  writeOff = undefined;
  vi.useRealTimers();
});

/** Places with something to calculate. `cost` takes the place off the list, unless the test wants it otherwise. */
function setUp(waiting: Place[], changes: Partial<CostingStore> = {}) {
  const pending = new Set(waiting);
  const cost = vi.fn<CostingStore['cost']>(async (place) => void pending.delete(place));
  const store: CostingStore = {
    noticeNewFacts: vi.fn<CostingStore['noticeNewFacts']>(async () => undefined),
    findPlaces: vi.fn<CostingStore['findPlaces']>(async () => [...pending]),
    cost,
    findWithoutStates: vi.fn<CostingStore['findWithoutStates']>(async () => []),
    makeStates: vi.fn<CostingStore['makeStates']>(async () => undefined),
    ...changes,
  };
  const log = { info: vi.fn<() => void>(), warn: vi.fn<() => void>() };
  writeOff = startWriteOff({ store, idleSeconds: IDLE_SECONDS, log });
  return { writeOff, store, cost, pending, log };
}
const settle = () => vi.advanceTimersByTimeAsync(0);

test('what has been left from before the start is caught up at once, although nobody has said anything new', async () => {
  const { cost } = setUp(['a', null, 'b']);
  await settle();

  expect(cost.mock.calls).toEqual([['a'], [null], ['b']]);
});

test('a shift that was saved is written off at once', async () => {
  const { writeOff: working, cost, pending } = setUp([]);
  await settle();
  pending.add('a');

  working.wake();
  await settle();

  expect(cost.mock.calls).toEqual([['a']]);
});

test('without a call everything is looked at again after a while: somebody may have written down new dishes', async () => {
  const { store } = setUp([]);
  await settle();
  expect(store.noticeNewFacts).toHaveBeenCalledTimes(1);

  await vi.advanceTimersByTimeAsync(IDLE_SECONDS * 1_000);

  expect(store.noticeNewFacts).toHaveBeenCalledTimes(2);
});

test('a warehouse that cannot be written keeps nobody else waiting, and it is tried again soon', async () => {
  let isClosed = true;
  const pending = new Set<Place>(['closed', 'open']);
  const cost = vi.fn<CostingStore['cost']>(async (place) => {
    if (place === 'closed' && isClosed) throw new Error('refused');
    pending.delete(place);
  });
  const { log } = setUp([], { cost, findPlaces: async () => [...pending] });
  await settle();
  expect(cost.mock.calls).toEqual([['closed'], ['open']]);
  expect(log.warn).toHaveBeenCalledTimes(1);

  isClosed = false;
  await vi.advanceTimersByTimeAsync(10_000);

  expect([...pending]).toEqual([]);
});

test('the pauses after failures grow, but never beyond ten seconds', async () => {
  const cost = vi.fn<CostingStore['cost']>().mockRejectedValue(new Error('refused'));
  setUp(['closed'], { cost });
  await vi.advanceTimersByTimeAsync(60_000);
  const before = cost.mock.calls.length;
  expect(before, 'not every second').toBeLessThan(12);

  await vi.advanceTimersByTimeAsync(10_000);

  expect(cost.mock.calls.length).toBeGreaterThan(before);
});

test('a warehouse that is busy for long does not hold up the next one', async () => {
  const busy = Promise.withResolvers<undefined>();
  const done: Place[] = [];
  const cost: CostingStore['cost'] = async (place) => {
    if (place === 'busy') await busy.promise;
    done.push(place);
  };
  let isFirst = true;
  const findPlaces = async () => {
    const places = isFirst ? ['busy', 'free'] : [];
    isFirst = false;
    return places;
  };
  setUp([], { cost, findPlaces });
  await settle();

  expect(done).toEqual(['free']);
  busy.resolve(undefined);
  await settle();
  expect(done).toEqual(['free', 'busy']);
});

test('a shift that has gone to another warehouse is taken from the first one and then written off in the other', async () => {
  const places: Place[][] = [['old'], ['new'], []];
  const { cost } = setUp([], { findPlaces: async () => places.shift() ?? [] });
  await settle();

  expect(cost.mock.calls).toEqual([['old'], ['new']]);
});

test('a call in the middle of the work is not forgotten', async () => {
  const slow = Promise.withResolvers<undefined>();
  const { writeOff: working, store } = setUp([], {
    noticeNewFacts: vi.fn<CostingStore['noticeNewFacts']>().mockImplementationOnce(() => slow.promise).mockResolvedValue(undefined),
  });
  working.wake();
  slow.resolve(undefined);
  await settle();

  expect(store.noticeNewFacts).toHaveBeenCalledTimes(2);
});

test('a database that is away does not end the work', async () => {
  const findPlaces = vi.fn<CostingStore['findPlaces']>().mockRejectedValueOnce(new Error('Connection terminated')).mockResolvedValue([]);
  setUp([], { findPlaces });
  await vi.advanceTimersByTimeAsync(5_000);

  expect(findPlaces.mock.calls.length).toBeGreaterThan(1);
});

test('after an upgrade the states are made again one warehouse after the other, once, and after the shifts', async () => {
  const order: string[] = [];
  let isBusy = false;
  setUp(['a'], {
    cost: async (place) => void order.push(`cost ${place}`),
    findPlaces: async () => (order.length === 0 ? ['a'] : []),
    findWithoutStates: async () => ['x', 'broken', 'y'],
    makeStates: async (id) => {
      expect(isBusy).toBe(false);
      isBusy = true;
      await Promise.resolve();
      isBusy = false;
      order.push(`states ${id}`);
      if (id === 'broken') throw new Error('refused');
    },
  });
  await vi.advanceTimersByTimeAsync(IDLE_SECONDS * 3_000);

  expect(order).toEqual(['cost a', 'states x', 'states broken', 'states y']);
});

test('a stop lets the work that is going on come to its end, and nothing new begins', async () => {
  const work = Promise.withResolvers<undefined>();
  const cost = vi.fn<CostingStore['cost']>(() => work.promise);
  const { writeOff: working } = setUp(['a', 'b', 'c', 'd', 'e'], { cost });
  await settle();
  const begun = cost.mock.calls.length;
  let hasStopped = false;
  const stopping = working.stop().then(() => {
    hasStopped = true;
  });
  await settle();
  expect(hasStopped).toBe(false);

  work.resolve(undefined);
  await stopping;

  expect(cost).toHaveBeenCalledTimes(begun);
});
