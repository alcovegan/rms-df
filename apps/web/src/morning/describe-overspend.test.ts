import { describe, expect, test } from 'vitest';

import type { Cause } from './ask-morning.ts';
import { describeOverspend, mainCauses } from './describe-overspend.ts';
import { CALCULATING, morning, NO_COST, NO_SHIFT, S5, venue } from './test-support/mornings.ts';

describe('yesterday against the target', () => {
  test('one venue alone is not the most of anything, and «Посмотреть» leads there', () => {
    const view = describeOverspend(morning([venue('Речная'), venue('Без кассы', NO_SHIFT, { hasTill: false })]));
    expect(view).toMatchObject({ kind: 'compared', sign: 1, worst: { name: 'Речная' }, isAmongOthers: false, isOneOfGroup: true, look: { name: 'Речная' }, isIncomplete: false, leftOut: [] });
  });

  test('of several the first one is the worst', () => {
    expect(describeOverspend(morning([venue('Пушкина'), venue('Советская', { ...S5, overspend: '-10' })]))).toMatchObject({ worst: { name: 'Пушкина' }, isAmongOthers: true });
  });

  test('less than planned is a good day, and a venue that has overspent is still named', () => {
    expect(describeOverspend(morning([venue('Одно', { ...S5, overspend: '-24.31' })], { overspend: '-24.31' }))).toMatchObject({ sign: -1, worst: undefined, look: { name: 'Одно' } });
    expect(describeOverspend(morning([venue('Пушкина'), venue('Советская', { ...S5, overspend: '-100' })], { overspend: '-65.34' }))).toMatchObject({ sign: -1, worst: { name: 'Пушкина' }, look: { name: 'Пушкина' } });
  });

  test('what is shown as 0,00 ₽ is neither more nor less', () => {
    expect(describeOverspend(morning([venue('Одно', { ...S5, overspend: '0.004' })], { overspend: '0.004' }))).toMatchObject({ sign: 0, worst: undefined });
  });

  test('it is said if dishes or whole venues are not in the sum', () => {
    const venues = [venue('Неполное', { ...S5, revenueWithoutCost: '520' }), venue('Без плана', { ...S5, overspend: null }, { target: null }), venue('Выходной', NO_SHIFT)];
    expect(describeOverspend(morning(venues))).toMatchObject({ isIncomplete: true, leftOut: ['Без плана'], isAmongOthers: false, isOneOfGroup: true });
  });
});

describe('what keeps the overspend from being told', () => {
  const NOTHING = { overspend: null } as const;

  test('nobody has worked, or no venue has a till', () => {
    expect(describeOverspend(morning([venue('Речная', NO_SHIFT)], NO_SHIFT))).toEqual({ kind: 'no_shift' });
    expect(describeOverspend(morning([venue('Речная', NO_SHIFT, { hasTill: false })], NO_SHIFT))).toEqual({ kind: 'no_till' });
  });

  test('all sales of the day belong to no venue: that is no day without a shift, whether there is a till or not', () => {
    const lost = { shiftCount: 1, revenue: '23142.5' } as const;
    for (const hasTill of [true, false]) {
      expect(describeOverspend(morning([venue('Речная', NO_SHIFT, { hasTill })], NO_SHIFT, lost))).toEqual({ kind: 'unassigned', revenue: '23142.5' });
    }
    expect(describeOverspend(morning([venue('Речная')], {}, lost)).kind).toBe('compared');
  });

  test('a venue is being calculated: it is named if there are others', () => {
    expect(describeOverspend(morning([venue('Ждём', CALCULATING), venue('Готово')], CALCULATING))).toEqual({ kind: 'calculating', waitsFor: ['Ждём'] });
    expect(describeOverspend(morning([venue('Ждём', CALCULATING)], CALCULATING))).toEqual({ kind: 'calculating', waitsFor: [] });
  });

  test('a cost without a target needs a target, no cost at all needs its reasons', () => {
    const bare = venue('Без плана', { ...S5, ...NOTHING }, { target: null });
    const unknown = venue('Без рецептур', NO_COST, { unknownCosts: [{ problem: 'no_recipe', revenue: '4500', dishNames: ['Борщ'] }] });
    expect(describeOverspend(morning([bare, unknown], NOTHING))).toEqual({ kind: 'no_target', venues: [bare] });
    expect(describeOverspend(morning([unknown], NOTHING))).toEqual({ kind: 'unknown_cost', unknownCosts: unknown.unknownCosts });
  });
});

test('at most two causes are named, the largest ones', () => {
  const cause = (name: string): Cause => ({ stockItemId: name, name, unit: 'kg', contribution: '1', averagePrice: '2', earlierAveragePrice: '1' });
  expect(mainCauses({ causes: ['a', 'b', 'c'].map(cause) }).map(({ name }) => name)).toEqual(['a', 'b']);
});
