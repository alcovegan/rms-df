import { decimal } from '@rms/domain';
import { describe, expect, test } from 'vitest';

import { compareOverspends, describeChartDay, describeFigures, lookAtGroup, lookAtVenue } from './day-figures.ts';

type Shift = Parameters<typeof lookAtVenue>[0][number];

const NOBODY = lookAtVenue([], decimal('13'));
const NOTHING_KNOWN = { cost: null, foodCost: null, revenueWithoutCost: null, overspend: null, deviation: null };

function shift(total: string, cost: string | null, changes: Partial<Shift> = {}): Shift {
  return { closedAt: '2026-12-25T20:30:00.000Z', receiptCount: 10, total, costing: { state: 'calculated', cost, foodCost: null, revenueWithoutCost: cost === null ? total : '0' }, ...changes };
}
const CALCULATING = shift('900', null, { costing: { state: 'calculating', cost: null, foodCost: null, revenueWithoutCost: '0' } });

describe('a venue', () => {
  test('S5 in one shift', () => {
    const day = lookAtVenue([shift('4500', '619.6551724138')], decimal('13'));
    expect(describeFigures(day, lookAtVenue([shift('3600', '1')], undefined))).toEqual({
      state: 'calculated',
      shiftCount: 1,
      openShiftCount: 0,
      receiptCount: 10,
      revenue: '4500',
      comparedRevenue: '3600',
      cost: '619.6551724138',
      foodCost: '13.8',
      revenueWithoutCost: '0',
      overspend: '34.6551724138',
      deviation: '0.8',
    });
  });

  test('all shifts of the day count together, also one that is still open', () => {
    const day = lookAtVenue([shift('1000', '100'), shift('500', null, { closedAt: null, receiptCount: 2 })], decimal('9'));
    expect(describeFigures(day, NOBODY)).toMatchObject({ shiftCount: 2, openShiftCount: 1, receiptCount: 12, revenue: '1500', cost: '100', revenueWithoutCost: '500', overspend: '10', deviation: null });
  });

  test('without a shift there is no revenue of 0, only the target', () => {
    expect(describeFigures(NOBODY, NOBODY)).toEqual({ state: 'calculated', shiftCount: 0, openShiftCount: 0, receiptCount: 0, revenue: null, comparedRevenue: null, ...NOTHING_KNOWN });
    expect(describeChartDay('2026-12-25', NOBODY)).toMatchObject({ revenue: null, foodCost: null, target: '13' });
  });

  test('one shift that is being calculated hides the costs of the others, not the revenue', () => {
    const day = lookAtVenue([shift('1000', '100'), CALCULATING], decimal('9'));
    expect(describeFigures(day, NOBODY)).toMatchObject({ state: 'calculating', revenue: '1900', ...NOTHING_KNOWN });
  });
});

describe('the group', () => {
  test('is the sum of its venues, and those without a shift do not count', () => {
    const group = lookAtGroup([lookAtVenue([shift('1000', '300')], decimal('20')), lookAtVenue([shift('3000', '100')], decimal('5.5')), lookAtVenue([], undefined)]);
    expect(describeFigures(group, NOBODY)).toMatchObject({ shiftCount: 2, revenue: '4000', cost: '400', foodCost: '10', overspend: '35', deviation: '0.9' });
    expect(describeChartDay('2026-12-25', group).target).toBe('9.1');
  });

  test('waits for a venue that is being calculated', () => {
    const group = lookAtGroup([lookAtVenue([shift('1000', '300')], decimal('20')), lookAtVenue([CALCULATING], decimal('20'))]);
    expect(describeFigures(group, NOBODY)).toMatchObject({ state: 'calculating', revenue: '1900', ...NOTHING_KNOWN });
  });

  test('without a venue that has worked there is nothing', () => {
    expect(describeChartDay('2026-12-25', lookAtGroup([NOBODY]))).toEqual({ day: '2026-12-25', state: 'calculated', revenue: null, foodCost: null, revenueWithoutCost: null, overspend: null, target: null });
  });
});

test('the largest overspend stands first, then the savings, and then those without one', () => {
  const named = [['a', undefined], ['b', '-65'], ['c', '100'], ['d', undefined], ['e', '60']] as const;
  const inOrder = named.map(([name, overspend]) => ({ name, overspend: overspend === undefined ? undefined : decimal(overspend) })).toSorted(compareOverspends);
  expect(inOrder.map(({ name }) => name).join('')).toBe('cebad');
});
