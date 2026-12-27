import { describe, expect, test, vi } from 'vitest';

import { describeAgo, describeCountedAfter, describeOpenedLater, describeRecentCount, describeRecentOpening } from './describe-arrival.ts';

/** 19:00 in Moscow. */
const NOW = new Date('2026-12-27T16:00:00.000Z');
const NOON = '2026-12-27T11:00:00.000Z';
/** What a person sees, with ordinary spaces. */
const plain = (text: string | undefined) => text?.replaceAll(/\s/g, ' ');

// Before the imports: a format of Intl keeps the time zone in which it was made.
vi.hoisted(() => vi.stubEnv('TZ', 'Europe/Moscow'));

test.each([
  ['2026-12-27T15:59:30.000Z', '27 декабря, 18:59, только что'],
  ['2026-12-27T15:35:00.000Z', '27 декабря, 18:35, 25 минут назад'],
  ['2026-12-27T14:00:00.000Z', '27 декабря, 17:00, 2 часа назад'],
  // The day of the calendar decides, and not 24 hours.
  ['2026-12-26T20:59:00.000Z', '26 декабря, 23:59, вчера'],
  ['2026-12-25T21:00:00.000Z', '26 декабря, 00:00, вчера'],
  ['2026-12-24T16:00:00.000Z', '24 декабря, 19:00, 3 дня назад'],
  // The mistake of January: the year is still the old one.
  ['2025-12-27T05:30:00.000Z', '27 декабря 2025, 08:30, 1 год назад'],
])('how long ago %s was', (came, words) => {
  expect(plain(describeAgo(came, NOW))).toBe(words);
});

test('what has not come yet, or when nobody knows the time, is only a day and a time', () => {
  expect(plain(describeAgo('2026-12-27T16:01:00.000Z', NOW))).toBe('27 декабря, 19:01');
  expect(plain(describeAgo('2025-12-27T05:30:00.000Z', undefined))).toBe('27 декабря 2025, 08:30');
});

describe('counted lately', () => {
  test('one item', () => {
    expect(plain(describeRecentCount(['Мука'], NOON, NOW))).toBe(
      'Мука: считали сегодня в 14:00. Если привезли раньше, выберите «Раньше» и укажите время: иначе товар посчитается дважды.',
    );
  });

  test.each([
    [['Куриное филе', 'Яйцо', 'Мука'], 'Куриное филе, Яйцо, Мука: последний раз считали сегодня в 14:00.'],
    [['Куриное филе', 'Яйцо', 'Мука', 'Соль'], 'Куриное филе, Яйцо и ещё 2: последний раз считали сегодня в 14:00.'],
  ])('several: %j', (names, start) => {
    expect(plain(describeRecentCount(names, NOON, NOW))).toContain(start);
  });

  test.each([
    ['2026-12-26T19:05:00.000Z', 'вчера в 22:05'],
    ['2026-12-25T07:00:00.000Z', '25 декабря в 10:00'],
  ])('%s', (at, words) => {
    expect(plain(describeRecentCount(['Соль'], at, NOW))).toContain(`считали ${words}.`);
  });
});

test('an opening balance contains the goods already, and nobody speaks of a count', () => {
  const words = plain(describeRecentOpening(['Соль', 'Яйцо'], '2026-12-27T09:00:00.000Z', NOW));

  expect(words).toBe('Соль, Яйцо: начальный остаток ввели сегодня в 12:00. Если привезли раньше, товар в нём уже есть: уберите его из приёмки.');
});

test('goods from before the opening balance', () => {
  expect(plain(describeOpenedLater(['Соль'], '2026-12-24T07:00:00.000Z', NOW))).toBe(
    'Соль: начали учитывать 24 декабря в 10:00. Если привезли раньше, товар уже в начальном остатке: уберите его из приёмки.',
  );
});

test('after a receipt: the count since then', () => {
  expect(plain(describeCountedAfter(NOON, NOW))).toBe('Потом товар считали, 27 декабря в 14:00. Остаток на складе — по этому подсчёту, приёмка его не увеличила.');
});
