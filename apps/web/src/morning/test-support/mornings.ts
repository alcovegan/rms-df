import type { ChartDay, Figures, Morning, MorningVenue } from '../ask-morning.ts';

/** S5 as the server tells it. */
export const S5: Figures = {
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
};
const UNKNOWN = { cost: null, foodCost: null, revenueWithoutCost: null, overspend: null, deviation: null } as const;
export const NO_SHIFT: Figures = { ...S5, ...UNKNOWN, shiftCount: 0, receiptCount: 0, revenue: null, comparedRevenue: null };
export const CALCULATING: Figures = { ...S5, ...UNKNOWN, state: 'calculating' };
export const NO_COST: Figures = { ...S5, ...UNKNOWN, revenueWithoutCost: '4500' };

export function venue(name: string, figures: Figures = S5, changes: Partial<MorningVenue> = {}): MorningVenue {
  return { id: name, name, city: 'Приозёрск', brandNames: [], hasTill: true, target: '13', ...figures, causes: [], unknownCosts: [], days: [], ...changes };
}

export function morning(
  venues: readonly MorningVenue[],
  group: Partial<Morning['group']> = {},
  unassigned: Morning['unassigned'] = { shiftCount: 0, revenue: '0' },
): Pick<Morning, 'group' | 'venues' | 'unassigned'> {
  return { venues: [...venues], group: { ...S5, target: '13', ...group }, unassigned };
}

export function chartDay(changes: Partial<ChartDay> = {}): ChartDay {
  return { day: '2026-12-25', state: 'calculated', revenue: '4500', foodCost: '13.8', revenueWithoutCost: '0', overspend: '34.6551724138', target: '13', ...changes };
}
