import { type Cause, type DayFigures, type DaySums, type Decimal, decimal, figuresOfDay, figuresOfGroup, sumUpDays } from '@rms/domain';

import type { Unit } from '../database/schema.ts';
import type { CostedShift } from '../sales/shift-reader.ts';

/* What a person sees of a day of a venue or of the whole group. Exact numbers as text, null for what nobody knows. */

export interface ShownFigures {
  readonly state: 'calculated' | 'calculating';
  readonly shiftCount: number;
  readonly openShiftCount: number;
  readonly receiptCount: number;
  /** Null without a shift: that is not a revenue of 0. */
  readonly revenue: string | null;
  /** The same weekday a week before. */
  readonly comparedRevenue: string | null;
  readonly cost: string | null;
  readonly foodCost: string | null;
  readonly revenueWithoutCost: string | null;
  readonly overspend: string | null;
  readonly deviation: string | null;
}

export interface ShownChartDay extends Pick<ShownFigures, 'state' | 'revenue' | 'foodCost' | 'revenueWithoutCost' | 'overspend'> {
  readonly day: string;
  readonly target: string | null;
}

/** One venue or all of them on one day. */
export interface LookedAt {
  readonly state: ShownFigures['state'];
  readonly shiftCount: number;
  readonly openShiftCount: number;
  readonly receiptCount: number;
  /** Undefined without a shift. While something is being calculated only the revenue of it can be told. */
  readonly figures: DayFigures | undefined;
  readonly target: Decimal | undefined;
}

type ShiftOfDay = Pick<CostedShift, 'closedAt' | 'receiptCount' | 'total' | 'costing'>;

function sumsOf({ total, costing }: ShiftOfDay): DaySums {
  return { revenue: decimal(total), cost: costing.cost === null ? undefined : decimal(costing.cost), revenueWithoutCost: decimal(costing.revenueWithoutCost) };
}

/** `shifts`: all of the day in the venue. */
export function lookAtVenue(shifts: readonly ShiftOfDay[], target: Decimal | undefined): LookedAt {
  return {
    state: shifts.some(({ costing }) => costing.state === 'calculating') ? 'calculating' : 'calculated',
    shiftCount: shifts.length,
    openShiftCount: shifts.filter(({ closedAt }) => closedAt === null).length,
    receiptCount: shifts.reduce((count, { receiptCount }) => count + receiptCount, 0),
    figures: shifts.length === 0 ? undefined : figuresOfDay(sumUpDays(shifts.map(sumsOf)), target),
    target,
  };
}

/** A venue that is being calculated keeps the whole group waiting: a part of the costs would look like all of them. */
export function lookAtGroup(venues: readonly LookedAt[]): LookedAt {
  const open = venues.flatMap(({ figures, target }) => (figures ? { figures, target } : []));
  const count = (name: 'shiftCount' | 'openShiftCount' | 'receiptCount'): number => venues.reduce((sum, venue) => sum + venue[name], 0);
  const { target, ...figures } = figuresOfGroup(open);
  return {
    state: venues.some(({ state }) => state === 'calculating') ? 'calculating' : 'calculated',
    shiftCount: count('shiftCount'),
    openShiftCount: count('openShiftCount'),
    receiptCount: count('receiptCount'),
    figures: open.length === 0 ? undefined : figures,
    target,
  };
}

function textOf(number: Decimal | undefined): string | null {
  return number?.toString() ?? null;
}

/** Nothing about costs before all of them are there. */
function describeCosts({ state, figures }: LookedAt) {
  const known = state === 'calculated' ? figures : undefined;
  return {
    cost: textOf(known?.cost),
    foodCost: textOf(known?.foodCost),
    revenueWithoutCost: textOf(known?.revenueWithoutCost),
    overspend: textOf(known?.overspend),
    deviation: textOf(known?.deviation),
  };
}

/** `compared`: the same a week before. */
export function describeFigures(day: LookedAt, compared: LookedAt): ShownFigures {
  const { state, shiftCount, openShiftCount, receiptCount, figures } = day;
  return {
    state,
    shiftCount,
    openShiftCount,
    receiptCount,
    revenue: textOf(figures?.revenue),
    comparedRevenue: textOf(compared.figures?.revenue),
    ...describeCosts(day),
  };
}

export function describeChartDay(day: string, seen: LookedAt): ShownChartDay {
  const { foodCost, revenueWithoutCost, overspend } = describeCosts(seen);
  return { day, state: seen.state, revenue: textOf(seen.figures?.revenue), foodCost, revenueWithoutCost, overspend, target: textOf(seen.target) };
}

/** Only of a day whose costs are all there. */
export function overspendOfDay({ state, figures }: LookedAt): Decimal | undefined {
  return state === 'calculated' ? figures?.overspend : undefined;
}

export interface ShownCause {
  readonly stockItemId: string;
  readonly name: string;
  readonly unit: Unit;
  readonly kind: 'goods' | 'preparation';
  readonly contribution: string;
  readonly averagePrice: string;
  readonly earlierAveragePrice: string;
}

/** Prices and contributions may be fractions without an end. So many places are more than a person ever sees. */
const SHOWN_DECIMAL_PLACES = 10;

export function describeCause({ contribution, averagePrice, earlierAveragePrice }: Cause, item: Pick<ShownCause, 'stockItemId' | 'name' | 'unit' | 'kind'>): ShownCause {
  return {
    ...item,
    contribution: contribution.roundedTo(SHOWN_DECIMAL_PLACES).toString(),
    averagePrice: averagePrice.toString(),
    earlierAveragePrice: earlierAveragePrice.toString(),
  };
}

interface Ranked {
  readonly overspend: Decimal | undefined;
}

/** Whoever has overspent most comes first. Equal ones and those about whom nothing can be said stay in their order. */
export function compareOverspends({ overspend: one }: Ranked, { overspend: other }: Ranked): number {
  if (!one || !other) return Number(one === undefined) - Number(other === undefined);
  return Number(other.isMoreThan(one)) - Number(one.isMoreThan(other));
}
