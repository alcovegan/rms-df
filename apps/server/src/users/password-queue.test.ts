import { expect, test } from 'vitest';

import { createPasswordQueue, TooBusyError } from './password-queue.ts';

/** Pieces of work that end when the test says so. */
function createWorks() {
  const ends: (() => void)[] = [];
  let atOnce = 0;
  let most = 0;
  const work = async () => {
    atOnce += 1;
    most = Math.max(most, atOnce);
    await new Promise<void>((resolve) => void ends.push(resolve));
    atOnce -= 1;
  };
  return { work, ends, mostAtOnce: () => most };
}

test('two at a time, the others wait for their turn', async () => {
  const inTurn = createPasswordQueue({ atOnce: 2, mostWaiting: 10 });
  const { work, ends, mostAtOnce } = createWorks();
  const all = Promise.all([1, 2, 3, 4, 5].map(() => inTurn(work)));
  for (let index = 0; index < 5; index += 1) {
    await expect.poll(() => ends.length).toBeGreaterThan(index);
    ends[index]?.();
  }
  await all;
  expect(mostAtOnce()).toBe(2);
});

test('whoever finds the queue full is sent away at once, and later there is room again', async () => {
  const inTurn = createPasswordQueue({ atOnce: 1, mostWaiting: 1 });
  const { work, ends } = createWorks();
  const [first, second] = [inTurn(work), inTurn(work)];
  await expect(inTurn(work)).rejects.toThrow(TooBusyError);
  ends[0]?.();
  await first;
  await expect.poll(() => ends.length).toBe(2);
  ends[1]?.();
  await second;
  await expect(inTurn(async () => 'done')).resolves.toBe('done');
});

test('a failure gives its place back', async () => {
  const inTurn = createPasswordQueue({ atOnce: 1, mostWaiting: 0 });
  await expect(inTurn(() => Promise.reject(new Error('no database')))).rejects.toThrow('no database');
  await expect(inTurn(async () => 'done')).resolves.toBe('done');
});
