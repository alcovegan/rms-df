import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { describeHints, describePeriod, describeWorth, largestOf } from './describe-shortage.ts';
import { shortageOf, shortagesIn } from './test-support/shortages.ts';

const NOW = new Date('2026-12-26T12:00:00.000Z');

beforeEach(() => vi.stubEnv('TZ', 'Europe/Moscow'));
afterEach(() => vi.unstubAllEnvs());

const period = (since: string, countedAt: string, isFirst = false, now = NOW) => describePeriod({ since: { at: since, isFirst }, countedAt }, now);

test.each([
  ['one month', '2026-12-12T12:00:00Z', '2026-12-26T12:00:00Z', 'с 12 по 26 декабря'],
  ['two months', '2026-11-28T12:00:00Z', '2026-12-03T12:00:00Z', 'с 28 ноября по 3 декабря'],
  ['the same month of two years', '2025-12-12T12:00:00Z', '2026-12-26T12:00:00Z', 'с 12 декабря 2025 по 26 декабря'],
  ['one day', '2026-12-26T05:00:00Z', '2026-12-26T12:00:00Z', 'за 26 декабря'],
  ['by the clock of the reader', '2026-12-11T22:30:00Z', '2026-12-25T21:30:00Z', 'с 12 по 26 декабря'],
  ['long ago, the year once', '2025-05-02T12:00:00Z', '2025-05-20T12:00:00Z', 'с 2 по 20 мая 2025'],
  ['long ago, over two months', '2025-04-28T12:00:00Z', '2025-05-20T12:00:00Z', 'с 28 апреля по 20 мая 2025'],
])('the period, %s', (_what, since, countedAt, words) => {
  expect(period(since, countedAt)).toBe(words);
});

test('the period over the end of the year that is just over', () => {
  expect(period('2026-12-28T12:00:00Z', '2027-01-03T12:00:00Z', false, new Date('2027-01-03T20:00:00Z'))).toBe('с 28 декабря 2026 по 3 января');
});

test('nobody has counted before: since the beginning, also on the very first day', () => {
  expect(period('2026-12-01T12:00:00Z', '2026-12-26T12:00:00Z', true)).toBe('с начала учёта, 1 декабря');
  expect(period('2026-12-26T05:00:00Z', '2026-12-26T12:00:00Z', true)).toBe('с начала учёта, 26 декабря');
});

test('money is never a zero: nothing is not said at all, and very little has its words', () => {
  expect([describeWorth('0'), describeWorth('0.00')]).toEqual([undefined, undefined]);
  expect(describeWorth('0.0036')).toBe('меньше\u00A0копейки');
  expect(describeWorth('0.005')?.replaceAll(/\s/g, ' ')).toBe('0,01 ₽');
  expect(describeWorth('1036.8')?.replaceAll(/\s/g, ' ')).toBe('1 036,80 ₽');
});

test('the three largest of all warehouses, the largest first', () => {
  const [flour, sauce, oil, free] = ['1036.8', '540', '812.5', '0'].map((cost, index) => shortageOf({ stockItemId: `item ${index}`, cost: `${Number(cost)}` }));
  if (!flour || !sauce || !oil || !free) throw new Error('Four of them');
  expect(largestOf(shortagesIn([flour, sauce], [oil, free]), 3).map(({ shortage, warehouseName }) => [shortage.stockItemId, warehouseName])).toEqual([
    ['item 0', 'Склад 1'],
    ['item 2', 'Склад 2'],
    ['item 1', 'Склад 1'],
  ]);
  expect(largestOf(shortagesIn([]), 3)).toEqual([]);
});

const plain = (texts: readonly string[]) => texts.map((text) => text.replaceAll(/\s/g, ' '));

test('without anything to hint at there is no hint', () => {
  expect(describeHints(shortageOf(), NOW)).toEqual([]);
});

test('too much at the count before', () => {
  expect(plain(describeHints(shortageOf({ previousSurplus: { quantity: '28', at: '2026-12-12T18:00:00.000Z' } }), NOW))).toEqual([
    'При прошлом подсчёте было на 28 кг больше, чем по учёту. Возможно, тогда ошиблись числом.',
  ]);
});

const reviewedBefore = { quantity: '0.8', userName: 'Ольга Соколова', at: '2026-12-26T10:15:00.000Z' } as const;

test('another quantity than the reviewed one', () => {
  // The hour is that of the machine: its formats are made before a test can choose another time zone.
  expect(plain(describeHints(shortageOf({ quantity: '1.8', reviewedBefore }), NOW))).toEqual([expect.stringMatching(/^После разбора изменилась, была 0,8 кг\. Разбирали 26 декабря, \d\d:15, Ольга Соколова\.$/)]);
});

test('back together with another one: nobody is told that this one has changed', () => {
  const [hint = ''] = plain(describeHints(shortageOf({ reviewedBefore }), NOW));
  expect(hint).toContain('Уже разбирали');
  expect(hint).not.toMatch(/изменилась, была/);
});
