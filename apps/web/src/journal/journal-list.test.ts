import { describe, expect, test, vi } from 'vitest';

import type { ServerAnswer } from '../lib/ask-server.ts';
import { askJournal, type JournalEntry, type JournalPart } from './ask-journal.ts';
import { createJournalList } from './journal-list.ts';

function entry(number: number): JournalEntry {
  return {
    id: String(number),
    at: '2026-12-24T09:00:01.000Z',
    userName: 'Анна Волкова',
    action: 'goods_receipt_recorded',
    documentId: `document-${number}`,
    happenedAt: '2026-12-24T09:00:00.000Z',
    warehouseName: 'Склад пиццы на Речной',
    lines: [],
  };
}
/** The entries from the newest number down to the oldest one. */
function part(newest: number, oldest: number, hasOlder = true): JournalPart {
  return { entries: Array.from({ length: newest - oldest + 1 }, (_, index) => entry(newest - index)), hasOlder };
}
function answered(data: JournalPart): ServerAnswer<JournalPart> {
  return { state: 'answered', data };
}

function openList(...answers: ServerAnswer<JournalPart>[]) {
  const askOlder = vi.fn<(before: string) => Promise<ServerAnswer<JournalPart>>>();
  for (const answer of answers) askOlder.mockResolvedValueOnce(answer);
  const list = createJournalList(askOlder);
  const numbers = () => list.getState().part?.entries.map(({ id }) => Number(id));
  return { list, askOlder, numbers };
}
const range = (newest: number, oldest: number) => part(newest, oldest).entries.map(({ id }) => Number(id));

test('older entries come below, until there are none', async () => {
  const { list, askOlder, numbers } = openList(answered(part(5, 3)), answered(part(2, 1, false)));
  list.takeLatest(part(8, 6));

  await list.showOlder();
  expect(numbers()).toEqual(range(8, 3));
  expect(list.getState().part?.hasOlder).toBe(true);
  await list.showOlder();

  expect(numbers()).toEqual(range(8, 1));
  expect(list.getState().part?.hasOlder).toBe(false);
  await list.showOlder();
  expect(askOlder.mock.calls, 'each time before the oldest one').toEqual([['6'], ['3']]);
});

test('a second press while they are on their way asks nothing', async () => {
  const { list, askOlder, numbers } = openList(answered(part(5, 3)));
  list.takeLatest(part(8, 6));

  const first = list.showOlder();
  expect(list.getState().older).toBe('loading');
  await Promise.all([first, list.showOlder()]);

  expect(askOlder).toHaveBeenCalledTimes(1);
  expect(list.getState().older).toBe('answered');
  expect(numbers()).toEqual(range(8, 3));
});

test('a failure is told, keeps what is there, and can be repeated', async () => {
  const { list, numbers } = openList({ state: 'server-down' }, answered(part(5, 5)));
  list.takeLatest(part(8, 6));

  await list.showOlder();
  expect(list.getState()).toMatchObject({ older: 'server-down', part: { hasOlder: true } });
  expect(numbers()).toEqual(range(8, 6));
  await list.showOlder();

  expect(list.getState().older).toBe('answered');
  expect(numbers()).toEqual(range(8, 5));
});

describe('the latest entries of the next question', () => {
  test('come on top, and what was loaded stays: nothing twice, nothing missing', async () => {
    const { list, numbers } = openList(answered(part(5, 3, false)));
    list.takeLatest(part(8, 6));
    await list.showOlder();

    list.takeLatest(part(10, 8));

    expect(numbers()).toEqual(range(10, 3));
    expect(list.getState().part?.hasOlder, 'the oldest ones are there already').toBe(false);
  });

  test('push the first ones down without a press too', () => {
    const { list, numbers } = openList();
    list.takeLatest(part(8, 6, false));
    list.takeLatest(part(9, 7));

    expect(numbers()).toEqual(range(9, 6));
    expect(list.getState().part?.hasOlder).toBe(false);
  });

  test('may have one in the middle that was written down later than its neighbours', () => {
    const { list, numbers } = openList();
    const { entries } = part(8, 5);
    list.takeLatest({ entries: entries.filter(({ id }) => id !== '7'), hasOlder: true });
    list.takeLatest(part(8, 6));

    expect(numbers()).toEqual(range(8, 5));
  });

  test('with nothing in common begin the list anew', () => {
    const { list, numbers } = openList();
    list.takeLatest(part(8, 1, false));
    list.takeLatest(part(20, 15));

    expect(numbers()).toEqual(range(20, 15));
    expect(list.getState().part?.hasOlder).toBe(true);
  });

  test('that begin anew are not mixed with older ones of the list from before', async () => {
    const { promise, resolve } = Promise.withResolvers<ServerAnswer<JournalPart>>();
    const list = createJournalList(() => promise);
    list.takeLatest(part(8, 6));
    const loading = list.showOlder();
    list.takeLatest(part(20, 15));
    resolve(answered(part(5, 3)));
    await loading;

    expect(list.getState().part).toEqual(part(20, 15));
    expect(list.getState().older).toBe('answered');
  });
});

test('an empty journal gets its first entries', () => {
  const { list, numbers } = openList();
  expect(numbers()).toBeUndefined();
  list.takeLatest({ entries: [], hasOlder: false });
  list.takeLatest(part(2, 1, false));

  expect(numbers()).toEqual([2, 1]);
});

test('the question names the entry, and an answer that says nothing about older ones means none', async () => {
  const request = vi.fn<typeof fetch>().mockImplementation(async () => Response.json({ entries: [entry(1)] }));

  expect(await askJournal(request)).toEqual({ state: 'answered', data: { entries: [entry(1)], hasOlder: false } });
  await askJournal(request, 'some id');
  expect(request.mock.calls.map(([url]) => url)).toEqual(['/api/audit-log', '/api/audit-log?before=some%20id']);
});
