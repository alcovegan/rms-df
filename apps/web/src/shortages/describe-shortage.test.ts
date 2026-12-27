import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import type { Shortage } from './ask-shortages.ts';
import { describeCounts, describeHints, describePeriod, describeTogether, describeWorth, largestOf } from './describe-shortage.ts';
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
  expect(describeHints(shortageOf(), [], NOW)).toEqual([]);
});

const reviewedBefore = { quantity: '0.8', userName: 'Ольга Соколова', at: '2026-12-26T10:15:00.000Z' } as const;
const before = (quantity: Shortage['quantity']) => ({ quantity, at: '2026-12-24T18:00:00.000Z' });
const after = (quantity: Shortage['quantity']) => ({ quantity, at: '2026-12-28T18:00:00.000Z' });
const MAYBE = 'Возможно, ошиблись числом или поздно записали приёмку.';

describe('a surplus right before or right after', () => {
  test('before: when, how much, and what is missing together', () => {
    const shortage = shortageOf({ quantity: '28.8', previousSurplus: before('28') });
    expect(plain(describeHints(shortage, [], NOW))).toEqual([`При прошлом подсчёте, 24 декабря, было на 28 кг больше, чем по учёту. Вместе не хватает 0,8 кг. ${MAYBE}`]);
    expect(describeTogether(shortage, [])?.replaceAll(/\s/g, ' ')).toBe('Вместе с прошлым подсчётом не хватает 0,8 кг.');
  });

  test('after: the goods were found again', () => {
    const shortage = shortageOf({ quantity: '3.68', nextSurplus: after('2.88') });
    expect(plain(describeHints(shortage, [], NOW))).toEqual([`При следующем подсчёте, 28 декабря, было на 2,88 кг больше, чем по учёту. Вместе не хватает 0,8 кг. ${MAYBE}`]);
    expect(describeTogether(shortage, [])?.replaceAll(/\s/g, ' ')).toBe('Вместе со следующим подсчётом не хватает 0,8 кг.');
  });

  test('on both sides, and nothing is missing together', () => {
    const shortage = shortageOf({ quantity: '3', previousSurplus: before('1'), nextSurplus: after('2') });
    expect(plain(describeHints(shortage, [], NOW))).toEqual([
      `При прошлом подсчёте, 24 декабря, было на 1 кг больше, чем по учёту. При следующем подсчёте, 28 декабря, было на 2 кг больше, чем по учёту. Вместе недостачи нет. ${MAYBE}`,
    ]);
    expect(describeTogether(shortage, [])?.replaceAll(/\s/g, ' ')).toBe('Вместе с прошлым и следующим подсчётом недостачи нет.');
    expect(plain(describeHints(shortageOf({ quantity: '1', nextSurplus: after('2') }), [], NOW))[0]).toContain('Вместе недостачи нет.');
  });

  test('only from a tenth of the shortage on, and what is told is what is set off', () => {
    const [enough, little] = [shortageOf({ quantity: '5', previousSurplus: before('0.5') }), shortageOf({ quantity: '5', previousSurplus: before('0.4999999999') })];
    expect(describeHints(enough, [], NOW)).toHaveLength(1);
    expect([describeHints(little, [], NOW), describeTogether(little, [])]).toEqual([[], undefined]);
    expect(plain(describeHints(shortageOf({ quantity: '5', previousSurplus: before('0.4'), nextSurplus: after('3') }), [], NOW))).toEqual([
      `При следующем подсчёте, 28 декабря, было на 3 кг больше, чем по учёту. Вместе не хватает 2 кг. ${MAYBE}`,
    ]);
  });

  test('one that stands between two shortages is named beside both and excuses neither', () => {
    const between = { quantity: '1', at: '2026-12-24T18:00:00.000Z' } as const;
    const [earlier, later] = [shortageOf({ countId: 'first', quantity: '1', nextSurplus: between }), shortageOf({ countId: 'third', quantity: '1', previousSurplus: between })];
    const all = [earlier, later];
    expect(plain(describeHints(earlier, all, NOW))).toEqual([`При следующем подсчёте, 24 декабря, было на 1 кг больше, чем по учёту. ${MAYBE}`]);
    expect(plain(describeHints(later, all, NOW))).toEqual([`При прошлом подсчёте, 24 декабря, было на 1 кг больше, чем по учёту. ${MAYBE}`]);
    expect(all.map((one) => describeTogether(one, all))).toEqual([undefined, undefined]);
    // Another item was counted at the same moment.
    expect(describeTogether(earlier, [earlier, { ...later, stockItemId: 'salt' }])).toBeDefined();
  });

  test('the card knows the other shortage although it is not among the largest', () => {
    const between = { quantity: '1', at: '2026-12-24T18:00:00.000Z' } as const;
    const [large, small] = [shortageOf({ quantity: '5', cost: '500', nextSurplus: between }), shortageOf({ countId: 'third', quantity: '1', cost: '1', previousSurplus: between })];
    const [shown] = largestOf(shortagesIn([large, small]), 1);
    expect(shown && describeTogether(shown.shortage, shown.inWarehouse)).toBeUndefined();
    const [elsewhere] = largestOf(shortagesIn([large], [small]), 1);
    expect(elsewhere && describeTogether(elsewhere.shortage, elsewhere.inWarehouse), 'the same item in another warehouse').toBeDefined();
  });

  test('less than can be shown is not told', () => {
    expect(describeHints(shortageOf({ quantity: '0.003', previousSurplus: before('0.0004') }), [], NOW)).toEqual([]);
  });

  test('it stands beside what has changed after a review', () => {
    expect(describeHints(shortageOf({ quantity: '28.8', previousSurplus: before('28'), reviewedBefore }), [], NOW)).toHaveLength(2);
  });
});

test.each([
  [1, undefined],
  [undefined, undefined],
  [2, 'Сложили 2 подсчёта, сделанных в пределах 12 часов. В итоге каждого число своё.'],
  [5, 'Сложили 5 подсчётов, сделанных в пределах 12 часов. В итоге каждого число своё.'],
  [21, 'Сложили 21 подсчёт, сделанный в пределах 12 часов. В итоге каждого число своё.'],
])('%s counts put together', (countsTogether, words) => {
  expect(describeCounts({ countsTogether })).toBe(words);
});

test('another quantity than the reviewed one', () => {
  // The hour is that of the machine: its formats are made before a test can choose another time zone.
  expect(plain(describeHints(shortageOf({ quantity: '1.8', reviewedBefore }), [], NOW))).toEqual([expect.stringMatching(/^После разбора изменилась, была 0,8 кг\. Разбирали 26 декабря, \d\d:15, Ольга Соколова\.$/)]);
});

test('nothing is said about another shortage of the item: each one is open for its own sake', () => {
  expect(plain(describeHints(shortageOf({ reviewedBefore }), [], NOW)).join(' ')).not.toMatch(/друг|обе/);
});
