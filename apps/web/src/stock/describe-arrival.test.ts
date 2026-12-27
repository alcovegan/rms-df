import { describe, expect, test, vi } from 'vitest';

import { describeAgo, describeCountedAfter, describeOpenedLater, describeRecentCount, describeRecentOpening, describeSide } from './describe-arrival.ts';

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

describe('counted lately: whether the goods were counted decides, and not the time alone', () => {
  test('one item', () => {
    expect(plain(describeRecentCount(['Мука'], NOON, NOW))).toBe(
      'Мука: считали сегодня в 14:00. Этот привоз вошёл в подсчёт? Тогда выберите «Раньше» и укажите время до подсчёта. Если не вошёл, оставьте «Сейчас».',
    );
  });

  test.each([
    [['Куриное филе', 'Яйцо', 'Мука'], 'Куриное филе, Яйцо, Мука: последний подсчёт — сегодня в 14:00.'],
    [['Куриное филе', 'Яйцо', 'Мука', 'Соль'], 'Куриное филе, Яйцо и ещё 2: последний подсчёт — сегодня в 14:00.'],
  ])('several, of which some were counted earlier: %j', (names, start) => {
    expect(plain(describeRecentCount(names, NOON, NOW))).toContain(start);
  });

  test.each([
    ['2026-12-26T19:05:00.000Z', 'вчера в 22:05'],
    ['2026-12-25T07:00:00.000Z', '25 декабря в 10:00'],
  ])('%s', (at, words) => {
    expect(plain(describeRecentCount(['Соль'], at, NOW))).toContain(`считали ${words}.`);
  });
});

describe('an opening balance: the goods may be in it or not', () => {
  const TODAY = '2026-12-27T09:00:00.000Z';

  test.each([
    ['some', 'уберите товар из приёмки.'],
    ['all', 'уберите товар: приёмка не нужна.'],
    ['order', 'уберите товар. Заказ останется в списке «Ждём».'],
  ] as const)('entered lately, what goes away: %s', (removal, words) => {
    expect(plain(describeRecentOpening(['Соль'], TODAY, NOW, removal))).toBe(
      `Соль: начальный остаток ввели сегодня в 12:00. Если этот привоз в него вошёл, ${words} Если не вошёл, оставьте «Сейчас».`,
    );
  });

  test('of several items the last one is told', () => {
    expect(plain(describeRecentOpening(['Соль', 'Яйцо'], TODAY, NOW, 'some'))).toContain('Соль, Яйцо: начальный остаток вводили, последний раз сегодня в 12:00. Если');
  });

  test('the typed time is before it: one advice for all groups', () => {
    const groups = [{ names: ['Соль'], at: '2026-12-24T07:00:00.000Z' }, { names: ['Яйцо'], at: TODAY }];

    expect(plain(describeOpenedLater(groups, NOW, 'some'))).toBe(
      'Соль: начали учитывать 24 декабря в 10:00, время привоза раньше. Яйцо: начали учитывать сегодня в 12:00, время привоза раньше. ' +
        'Если привоз вошёл в начальный остаток, уберите товар из приёмки. Если не вошёл, выберите «Сейчас».',
    );
  });
});

test('on which side of the count the typed time is, and what follows from it', () => {
  expect(plain(describeSide('before', ['Мука'], NOON, NOW))).toBe('Мука: это до подсчёта сегодня в 14:00, остаток не изменится.');
  expect(plain(describeSide('after', ['Мука'], NOON, NOW))).toBe('Мука: это после подсчёта сегодня в 14:00, привоз прибавится к посчитанному.');
  expect(plain(describeSide('after', ['Мука', 'Соль'], NOON, NOW))).toBe('Мука, Соль: это после подсчёта, последний — сегодня в 14:00, привоз прибавится к посчитанному.');
});

test('after a receipt: the count since then', () => {
  expect(plain(describeCountedAfter(NOON, NOW))).toBe('Потом товар считали, 27 декабря в 14:00. Остаток считается от этого подсчёта, приёмка его не увеличила. Если этот привоз тогда не посчитали, посчитайте товар ещё раз.');
});
