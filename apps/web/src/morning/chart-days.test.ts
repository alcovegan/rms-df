import { describe, expect, test } from 'vitest';

import { type ChartKind, describeChart, toPoint } from './chart-days.ts';
import { chartDay } from './test-support/mornings.ts';

const plain = (text: string | undefined) => text?.replaceAll(/\s/g, ' ');
const KINDS: readonly ChartKind[] = ['overspend', 'foodCost', 'revenue'];

describe('what a day of a chart says', () => {
  test('its value in words', () => {
    expect(KINDS.map((kind) => plain(toPoint(kind, chartDay()).reading))).toEqual(['Переплата 34,66 ₽', '13,8 %', '4 500 ₽']);
    expect(plain(toPoint('overspend', chartDay({ overspend: '-24.31' })).reading)).toBe('Меньше плана на 24,31 ₽');
    expect(toPoint('overspend', chartDay({ overspend: '-0.001' })).reading).toBe('Ровно по плану');
  });

  test('a day without a shift has no value, and that is no 0', () => {
    const day = chartDay({ revenue: null, foodCost: null, revenueWithoutCost: null, overspend: null });
    for (const kind of KINDS) expect(toPoint(kind, day)).toEqual({ day: day.day, value: undefined, reading: 'Смен не было' });
  });

  test('a part without a cost makes the overspend and the food cost incomplete, not the revenue', () => {
    const day = chartDay({ revenueWithoutCost: '520' });
    expect(KINDS.map((kind) => plain(toPoint(kind, day).note))).toEqual(['День неполный: без себестоимости 520 ₽ выручки', 'День неполный: без себестоимости 520 ₽ выручки', undefined]);
  });

  test.each([
    ['still being calculated', { state: 'calculating', foodCost: null, revenueWithoutCost: null, overspend: null }, 'Себестоимость ещё считается', 'Себестоимость ещё считается'],
    ['no target', { overspend: null, target: null }, 'План не задан', '13,8 %'],
    ['no cost', { foodCost: null, revenueWithoutCost: '4500', overspend: null }, 'Себестоимость неизвестна', 'Себестоимость неизвестна'],
    ['everything given away', { revenue: '0', foodCost: null }, 'Переплата 34,66 ₽', 'Выручки не было'],
  ] as const)('%s', (_what, changes, overspend, foodCost) => {
    expect([toPoint('overspend', chartDay(changes)), toPoint('foodCost', chartDay(changes))].map(({ reading }) => plain(reading))).toEqual([overspend, foodCost]);
  });
});

test('a chart tells its days, its last value and between what the values lie', () => {
  const points = [
    chartDay({ day: '2026-11-28', overspend: '70.5' }),
    chartDay({ day: '2026-12-10', revenue: null, overspend: null }),
    chartDay({ day: '2026-12-11', overspend: '-9.5' }),
    chartDay(),
  ].map((day) => toPoint('overspend', day));
  const { name, summary } = describeChart('overspend', points);
  expect(name).toBe('Переплата за продукты по дням, 28 дней: с 28 ноября по 25 декабря');
  expect(plain(summary)).toBe('25 декабря: Переплата 34,66 ₽. Максимум 28 ноября: Переплата 70,50 ₽. Минимум 11 декабря: Меньше плана на 9,50 ₽.');
});

test('one known day is neither the highest nor the lowest', () => {
  expect(plain(describeChart('revenue', [toPoint('revenue', chartDay())]).summary)).toBe('25 декабря: 4 500 ₽.');
});
