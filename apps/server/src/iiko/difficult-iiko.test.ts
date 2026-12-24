import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import type { TillAnswer } from '../till/till.ts';
import { createIikoTill } from './iiko-till.ts';
import { DifficultIiko, type DifficultShift, type Sale } from './test-support/difficult-iiko.ts';
import { linesOf, LIST, REPORT, type RecordedIiko } from './test-support/recorded-iiko.ts';

const NOW = new Date('2026-12-24T12:00:00Z');
const DAY_MS = 86_400_000;

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
});
afterEach(() => {
  vi.useRealTimers();
});

const daysAgo = (days: number) => new Date(NOW.getTime() - days * DAY_MS).toISOString();
const dayAgo = (days: number) => daysAgo(days).slice(0, 10);

function read(iiko: RecordedIiko, { since = daysAgo(7), openShifts = [] as readonly string[] } = {}): Promise<TillAnswer> {
  const till = createIikoTill({
    url: 'https://iiko.example',
    login: 'exchange',
    password: 'secret',
    timeZone: 'Europe/Moscow',
    request: iiko.request,
    onPlaceLost: () => {},
  });
  return till.readShifts({
    visitorId: '7e0ad4c3-6fd1-4b0f-9b1a-5a3a1a3c9f10',
    stopping: new AbortController().signal,
    since,
    openShifts,
  });
}

/** A closed shift with one sale for every sum. */
function shiftOf(number: number, days: number, ...sums: readonly number[]): DifficultShift {
  const day = dayAgo(days);
  const sales = sums.map((sum, index): Sale => ({ day, receipt: index + 1, dish: `Блюдо ${index}`, sum }));
  return { number, openDate: `${day}T10:00:00`, closeDate: `${day}T23:00:00`, sales };
}

const totalsOf = ({ shifts }: TillAnswer) =>
  Object.fromEntries(shifts.map(({ number, saleLines }) => [number, saleLines.map(({ sum }) => sum.toString()).toSorted()]));

const daysFromTo = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / DAY_MS;

describe('the period', () => {
  test('a long absence: every shift since then, no question longer than 28 days', async () => {
    const shifts = Array.from({ length: 80 }, (_, index) => shiftOf(index + 1, index, 100 + index));
    const iiko = new DifficultIiko({ shifts });

    const answer = await read(iiko, { since: daysAgo(60) });

    expect(answer.shifts.map(({ number }) => number).toSorted((one, other) => one - other)).toEqual(
      Array.from({ length: 61 }, (_, index) => index + 1),
    );
    expect(answer).toMatchObject({ refusedShifts: [], leftovers: [] });
    const lists = iiko.calls.filter(({ errand }) => errand === LIST).map(({ query }) => query);
    for (const query of lists) {
      // Both ends count.
      expect(daysFromTo(query.get('openDateFrom') ?? '', query.get('openDateTo') ?? '') + 1).toBeLessThanOrEqual(28);
    }
    const reports = iiko.calls.filter(({ errand }) => errand === REPORT).map(({ body }) => body);
    for (const body of reports) {
      const [, from = '', to = ''] = /"from":"([^"]+)","to":"([^"]+)"/.exec(body) ?? [];
      expect(daysFromTo(from, to)).toBeLessThanOrEqual(28);
    }
  });

  test('a shift is never told twice where two questions meet', async () => {
    const shifts = Array.from({ length: 57 }, (_, index) => shiftOf(1, index, 100 + index));

    const { shifts: found } = await read(new DifficultIiko({ shifts }), { since: daysAgo(56) });

    expect(new Set(found.map(({ tillShiftId }) => tillShiftId)).size).toBe(found.length);
    expect(found.every(({ saleLines }) => saleLines.length === 1)).toBe(true);
    expect(found).toHaveLength(57);
  });

  test('an old shift that RMS still has as open is asked about alone, not with all the days since', async () => {
    const forgotten = { ...shiftOf(3, 40, 100, 5_000), closeDate: `${dayAgo(1)}T23:00:00` };
    const iiko = new DifficultIiko({ shifts: [forgotten, shiftOf(4, 30, 70), shiftOf(5, 2, 90)] });

    const answer = await read(iiko, { openShifts: [`${dayAgo(40)}T07:00:00.000Z`] });

    expect(totalsOf(answer)).toEqual({ 3: ['100', '5000'], 5: ['90'] });
    expect(answer.shifts.find(({ number }) => number === 3)?.closedAt).not.toBeNull();
    expect(answer.leftovers).toEqual([]);
    expect(iiko.calls.filter(({ errand }) => errand === LIST)).toHaveLength(2);
  });

  test('an open shift inside the period costs no question of its own', async () => {
    const iiko = new DifficultIiko({ shifts: [{ ...shiftOf(5, 2, 90), closeDate: null }] });

    await read(iiko, { openShifts: [`${dayAgo(2)}T07:00:00.000Z`] });

    expect(iiko.calls.filter(({ errand }) => errand === LIST)).toHaveLength(1);
  });

  test('sales of the first day do not go to a shift of the day before', async () => {
    // Number 1 every day, and the shift of the first day has sold nothing yet.
    const shifts = [shiftOf(1, 8, 800), shiftOf(1, 7), shiftOf(1, 6, 600)];

    const answer = await read(new DifficultIiko({ shifts }));

    const sumsByDay = answer.shifts.map(({ openedAt, saleLines }) => [openedAt.slice(0, 10), ...saleLines.map(({ sum }) => sum.toString())]);
    expect(new Map(sumsByDay.map(([day, ...sums]) => [day, sums]))).toEqual(new Map([[dayAgo(7), []], [dayAgo(6), ['600']]]));
  });
});

describe('numbers', () => {
  test('binary tails: the same sales are the same numbers, whatever the order was', async () => {
    const day = dayAgo(1);
    const sums = [0.1, 0.2, 0.3, 1.1, 2.2, 3.3, 1000.01, 2000.02];
    const sales = sums.map((sum): Sale => ({ day, receipt: null, sum }));
    const iiko = new DifficultIiko({ shifts: [{ ...shiftOf(1, 1), sales }] });

    const totals = [];
    for (let poll = 0; poll < 8; poll += 1) totals.push(JSON.stringify(totalsOf(await read(iiko))));

    expect(new Set(totals)).toEqual(new Set(['{"1":["3007.23"]}']));
  });

  test('cells rounded on their own: half a kopeck per line is no disagreement', async () => {
    const third = 33.333333;
    const iiko = new DifficultIiko({ shifts: [shiftOf(1, 1, third, third, third)], roundsCells: true });

    const answer = await read(iiko);

    expect(answer.refusedShifts).toEqual([]);
    expect(totalsOf(answer)).toEqual({ 1: ['33.33', '33.33', '33.33'] });
  });

  test('quantities rounded to grams', async () => {
    const day = dayAgo(1);
    const sales = [1, 2, 3].map((receipt): Sale => ({ day, receipt, sum: 10, quantity: 0.3333333 }));
    const iiko = new DifficultIiko({ shifts: [{ ...shiftOf(1, 1), sales }], roundsCells: true });

    expect((await read(iiko)).refusedShifts).toEqual([]);
  });

  test('a kopeck on one line is a disagreement', async () => {
    const iiko = new DifficultIiko({
      shifts: [shiftOf(1, 1, 100, 0.01)],
      losesLine: (_shift, { sum }) => sum === 0.01,
    });

    expect((await read(iiko)).refusedShifts).toEqual([1]);
  });
});

describe('one bad shift', () => {
  test('is refused by its number after several attempts, all the others are read', async () => {
    const iiko = new DifficultIiko({
      shifts: [shiftOf(1, 3, 100), shiftOf(2, 2, 200, 50), shiftOf(3, 1, 300)],
      losesLine: ({ number }, { sum }) => number === 2 && sum === 50,
    });

    const answer = await read(iiko);

    expect(answer.refusedShifts).toEqual([2]);
    expect(totalsOf(answer)).toEqual({ 1: ['100'], 3: ['300'] });
    expect(iiko.calls.filter(({ errand }) => errand === REPORT)).toHaveLength(6);
  });

  test('all of its lines are missing', async () => {
    const iiko = new DifficultIiko({ shifts: [shiftOf(1, 3, 0), shiftOf(2, 2, 200)], losesLine: ({ number }) => number === 1 });

    expect(await read(iiko)).toMatchObject({ refusedShifts: [1], shifts: [{ number: 2 }] });
  });
});

describe('sales that fit no shift', () => {
  test('are told by number, day and count, and stop nothing', async () => {
    const [first, second] = [dayAgo(3), dayAgo(1)];
    const twoDays = { ...shiftOf(1, 3, 100), sales: [{ day: first, sum: 100 }, { day: second, sum: 7_000 }, { day: second, receipt: 5, sum: 1 }] };
    const outside: DifficultShift = { number: null, openDate: '', isUnlisted: true, sales: [{ day: second, sum: 55 }] };

    const answer = await read(new DifficultIiko({ shifts: [twoDays, outside] }));

    expect(totalsOf(answer)).toEqual({ 1: ['100'] });
    expect(answer.refusedShifts).toEqual([]);
    expect(answer.leftovers.toSorted((one, other) => other.lines - one.lines)).toEqual([
      { shiftNumber: 1, accountingDay: second, lines: 2 },
      { shiftNumber: null, accountingDay: second, lines: 1 },
    ]);
  });

  test('where two questions meet they are told once', async () => {
    const lost = Array.from({ length: 56 }, (_, index): DifficultShift => ({ ...shiftOf(500 + index, index, 1), isUnlisted: true }));
    const listed = Array.from({ length: 56 }, (_, index) => shiftOf(100 + index, index, 1));

    const { leftovers } = await read(new DifficultIiko({ shifts: [...listed, ...lost] }), { since: daysAgo(55) });

    expect(leftovers).toHaveLength(56);
  });
});

test('what the list says about the sum comes along, to be compared with', async () => {
  const empty = { ...shiftOf(1, 1), payOrders: 84_500.5 };
  const silent = { ...shiftOf(2, 1), payOrders: null };

  const { shifts } = await read(new DifficultIiko({ shifts: [empty, silent] }));

  const declared = Object.fromEntries(shifts.map(({ number, declaredTotal }) => [number, declaredTotal?.toString()]));
  expect(declared).toEqual({ 1: '84500.5', 2: undefined });
});

describe('texts and times', () => {
  test('a cut emoji becomes the text that the database gives back', async () => {
    const day = dayAgo(1);
    const iiko = new DifficultIiko({ shifts: [{ ...shiftOf(1, 1), sales: [{ day, dish: 'Чай \ud83c', sum: 1 }] }] });

    const [shift] = (await read(iiko)).shifts;

    expect(shift && linesOf(shift)).toEqual(['null | Чай \ufffd | Чай \ufffd | 1 | 1']);
  });
});
