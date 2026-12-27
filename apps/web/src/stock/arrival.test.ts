import { beforeEach, describe, expect, test, vi } from 'vitest';

import { findArrivalMistakes, findRecent, findSides, itemsInLines, readMoment } from './arrival.ts';
import type { CountedItem } from './ask-counted-items.ts';
import type { EnteredLine } from './entered-document.ts';

/** 19:00 in Moscow. */
const NOW = new Date('2026-12-27T16:00:00.000Z');
const HOUR_MS = 3_600_000;
const hoursAgo = (hours: number) => new Date(NOW.getTime() - hours * HOUR_MS).toISOString();

beforeEach(() => vi.stubEnv('TZ', 'Europe/Moscow'));

function item(stockItemId: string, openedAt: string | null, lastCountedAt: string | null = null): CountedItem {
  return { stockItemId, openedAt, lastCountedAt };
}

function lineOf(stockItemId: string): EnteredLine {
  return { key: stockItemId, stockItemId, quantity: '9,5', price: '360' };
}

describe('the typed moment', () => {
  test.each([
    ['Europe/Moscow', '2026-12-27T08:30', '2026-12-27T05:30:00.000Z'],
    ['Asia/Vladivostok', '2026-02-10T06:15', '2026-02-09T20:15:00.000Z'],
    // The clock of summer belongs to the day of the arrival.
    ['Europe/Berlin', '2026-07-15T00:30', '2026-07-14T22:30:00.000Z'],
  ])('is one by the clock on the wall, %s', (timeZone, typed, moment) => {
    vi.stubEnv('TZ', timeZone);

    expect(readMoment(typed)).toBe(moment);
  });

  test.each([undefined, '', '2026-12-27T'])('that is not complete (%j) is none', (typed) => {
    expect(readMoment(typed)).toBeUndefined();
  });
});

describe('mistakes', () => {
  const mistakeOf = (entered: { isEarlier?: boolean; cameAt?: string | undefined }, now: Date | undefined) => findArrivalMistakes({ ...entered, lines: [] }, [], now).moment;

  test.each([
    ['nothing is typed', undefined, 'missing'],
    ['26 for the year', '0026-12-27T08:30', 'old'],
    ['the last minute that is too old', '1999-12-31T23:59', 'old'],
    ['the first one that is not', '2000-01-01T00:00', undefined],
    ['this very minute', '2026-12-27T19:00', undefined],
    ['the next minute', '2026-12-27T19:01', 'ahead'],
  ])('%s', (_what, cameAt, mistake) => {
    expect(mistakeOf({ isEarlier: true, cameAt }, NOW)).toBe(mistake);
  });

  test('as long as nobody has told the time, the clock of the phone does not say what the future is', () => {
    expect(mistakeOf({ isEarlier: true, cameAt: '2099-01-01T00:00' }, undefined)).toBeUndefined();
  });

  test('a receipt of now has none, whatever was typed before', () => {
    expect(mistakeOf({ cameAt: '0026-12-27T08:30' }, NOW)).toBeUndefined();
    expect(mistakeOf({ isEarlier: false }, NOW)).toBeUndefined();
  });
});

describe('what may count twice if the goods are recorded with the time of now', () => {
  test('72 hours, not a second more', () => {
    const items = [item('chicken', null, hoursAgo(72)), item('egg', null, hoursAgo(72.001))];

    expect(findRecent(['chicken', 'egg'], items, NOW)).toEqual({ counted: { itemIds: ['chicken'], at: hoursAgo(72) } });
  });

  test('what happened to the item last decides, and a count of the same moment comes after the opening balance', () => {
    const items = [item('chicken', hoursAgo(9), hoursAgo(5)), item('egg', hoursAgo(7)), item('salt', hoursAgo(100), null), item('oil', hoursAgo(3), hoursAgo(3))];

    expect(findRecent(['chicken', 'egg', 'salt', 'oil'], items, NOW)).toEqual({
      counted: { itemIds: ['chicken', 'oil'], at: hoursAgo(3) },
      opened: { itemIds: ['egg'], at: hoursAgo(7) },
    });
  });

  test('only what stands in the lines, in their order, with the last moment of all', () => {
    const items = [item('chicken', null, hoursAgo(5)), item('egg', null, hoursAgo(2)), item('salt', null, hoursAgo(1))];

    expect(findRecent(['egg', 'chicken', 'flour'], items, NOW)).toEqual({ counted: { itemIds: ['egg', 'chicken'], at: hoursAgo(2) } });
  });

  test('a count from a moment ago is recent, also if the clocks do not agree to the second', () => {
    expect(findRecent(['chicken'], [item('chicken', null, hoursAgo(-0.001))], NOW).counted).toBeDefined();
  });
});

describe('what was in the opening balance already', () => {
  const items = [item('chicken', '2026-12-24T07:00:00.000Z'), item('egg', '2026-12-24T07:00:00.000Z'), item('oil', '2026-12-25T07:00:00.000Z'), item('salt', null, hoursAgo(1))];

  const openedLater = (cameAt: string, ...itemIds: readonly string[]) =>
    findArrivalMistakes({ isEarlier: true, cameAt, lines: itemIds.map(lineOf) }, items, NOW).openedLater;

  test('everything that was opened at that moment or later, together with what was opened with it', () => {
    expect(openedLater('2026-12-24T10:00', 'oil', 'chicken', 'salt', 'egg')).toEqual([
      { itemIds: ['oil'], at: '2026-12-25T07:00:00.000Z' },
      { itemIds: ['chicken', 'egg'], at: '2026-12-24T07:00:00.000Z' },
    ]);
  });

  test('a minute later it was not', () => {
    expect(openedLater('2026-12-24T10:01', 'chicken', 'salt')).toEqual([]);
  });

  test('nobody asks about it while the moment itself is wrong, or for goods that come now', () => {
    expect(openedLater('0026-12-24T10:00', 'chicken')).toEqual([]);
    expect(findArrivalMistakes({ cameAt: '2026-12-24T10:00', lines: [lineOf('chicken')] }, items, NOW)).toEqual({ openedLater: [] });
  });
});

describe('on which side of the last count the typed moment is', () => {
  /** Counted at 14:00 in Moscow, some of them days ago. */
  const items = [item('chicken', null, '2026-12-27T11:00:00.000Z'), item('egg', null, '2026-12-27T06:00:00.000Z'), item('salt', null, '2026-12-20T11:00:00.000Z'), item('oil', '2026-12-26T07:00:00.000Z', '2026-12-27T11:00:00.000Z'), item('flour', '2026-12-20T07:00:00.000Z')];
  const sidesAt = (cameAt: string, ...itemIds: readonly string[]) => findSides({ isEarlier: true, cameAt, lines: itemIds.map(lineOf) }, items, NOW);

  test('every item on its own side', () => {
    expect(sidesAt('2026-12-27T12:00', 'chicken', 'egg', 'flour')).toEqual({
      before: { itemIds: ['chicken'], at: '2026-12-27T11:00:00.000Z' },
      after: { itemIds: ['egg'], at: '2026-12-27T06:00:00.000Z' },
    });
  });

  test('exactly at the count is after it: the receipt is recorded later', () => {
    expect(sidesAt('2026-12-27T14:00', 'chicken')).toEqual({ after: { itemIds: ['chicken'], at: '2026-12-27T11:00:00.000Z' } });
    expect(sidesAt('2026-12-27T13:59', 'chicken')).toEqual({ before: { itemIds: ['chicken'], at: '2026-12-27T11:00:00.000Z' } });
  });

  test('an old count matters only to what came before it', () => {
    expect(sidesAt('2026-12-20T13:00', 'salt')).toEqual({ before: { itemIds: ['salt'], at: '2026-12-20T11:00:00.000Z' } });
    expect(sidesAt('2026-12-20T15:00', 'salt')).toEqual({});
  });

  test('nothing is said of a moment that cannot be sent, of an item that was not there yet, or of now', () => {
    expect(sidesAt('2026-12-27T21:00', 'chicken')).toEqual({});
    expect(sidesAt('', 'chicken')).toEqual({});
    expect(sidesAt('2026-12-26T09:00', 'oil')).toEqual({});
    expect(findSides({ cameAt: '2026-12-27T12:00', lines: [lineOf('chicken')] }, items, NOW)).toEqual({});
  });
});

test('an item in two lines is one item, and an empty line is none', () => {
  expect(itemsInLines({ lines: ['egg', '', 'chicken', 'egg'].map(lineOf) })).toEqual(['egg', 'chicken']);
});
