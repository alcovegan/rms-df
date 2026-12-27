import type { Price } from './exact-stock.js';

/**
 * What the morning screen has to say about one venue on one day, counted without the code of the product: every number is
 * a fraction of two whole numbers, and nothing is rounded before the very end.
 */
export interface Fraction {
  readonly top: bigint;
  /** Above 0. */
  readonly bottom: bigint;
}

const HUNDRED: Fraction = { top: 100n, bottom: 1n };
/** An item is a cause from a fifth of the overspend on. */
const LEAST_PART = 5n;
const MONEY_PLACES = 2;
const PERCENT_PLACES = 1;

/** `-12.5` is minus 125 tenths. */
export function fraction(text: string): Fraction {
  const [, sign = '', whole = '', rest = ''] = /^(-?)(\d+)(?:\.(\d+))?$/.exec(text) ?? [];
  if (whole === '') throw new Error(`Expected an exact decimal number as text, got "${text}"`);
  return { top: BigInt(`${sign}${whole}${rest}`), bottom: 10n ** BigInt(rest.length) };
}

export function plus(one: Fraction, other: Fraction): Fraction {
  return { top: one.top * other.bottom + other.top * one.bottom, bottom: one.bottom * other.bottom };
}

export function minus(one: Fraction, other: Fraction): Fraction {
  return plus(one, { top: -other.top, bottom: other.bottom });
}

export function times(one: Fraction, other: Fraction): Fraction {
  return { top: one.top * other.top, bottom: one.bottom * other.bottom };
}

export function divide(one: Fraction, other: Fraction): Fraction {
  if (other.top === 0n) throw new Error('Division by zero');
  const sign = other.top < 0n ? -1n : 1n;
  return { top: sign * one.top * other.bottom, bottom: sign * other.top * one.bottom };
}

export function isMore(one: Fraction, other: Fraction): boolean {
  return minus(one, other).top > 0n;
}

const NOTHING: Fraction = { top: 0n, bottom: 1n };

export function sumOf(all: readonly Fraction[]): Fraction {
  return all.reduce(plus, NOTHING);
}

/** With exactly so many places, exactly half goes away from zero, and nothing has no sign. */
export function rounded({ top, bottom }: Fraction, places: number): string {
  const size = top < 0n ? -top : top;
  const units = (2n * size * 10n ** BigInt(places) + bottom) / (2n * bottom);
  const digits = String(units).padStart(places + 1, '0');
  const text = places === 0 ? digits : `${digits.slice(0, -places)}.${digits.slice(-places)}`;
  return top < 0n && units > 0n ? `-${text}` : text;
}

/** Money as it is shown: `34.66`, `120.00`. */
export function kopecks(amount: Fraction): string {
  return rounded(amount, MONEY_PLACES);
}

/** Percent with one place at most: `13.8`, `14`, `-0.5`. */
export function percent(share: Fraction): string {
  return rounded(share, PERCENT_PLACES).replace(/\.0$/, '');
}

/** All digits, without zeros at the end. For numbers that end: sums of money and products with a percentage. */
export function allDigits({ top, bottom }: Fraction): string {
  for (let places = 0; places <= 40; places += 1) {
    const units = top * 10n ** BigInt(places);
    if (units % bottom === 0n) return rounded({ top, bottom }, places);
  }
  throw new Error(`${top} / ${bottom} does not end`);
}

export interface SoldAmount {
  readonly revenue: string;
  /** Null if it is not known. */
  readonly cost: string | null;
}
/** What the sales with a known cost have taken of one item in one warehouse. */
export interface TakenAmount {
  readonly item: string;
  readonly quantity: string;
  readonly cost: string;
  /** 28 days before. Null: no document had touched the item yet. A price of 0 is as good as none. */
  readonly earlierPrice: Price | null;
}
export interface DayInput {
  readonly target: string | null;
  readonly sales: readonly SoldAmount[];
  readonly items: readonly TakenAmount[];
}

export interface Cause {
  readonly item: string;
  readonly contribution: Fraction;
}
/** Not rounded. Whoever shows a number rounds it with the functions above. */
export interface ExactDay {
  readonly revenue: Fraction;
  readonly cost: Fraction | null;
  readonly revenueWithoutCost: Fraction;
  /** Already rounded: a deviation is told against what a person sees. */
  readonly foodCost: string | null;
  readonly deviation: string | null;
  readonly overspend: Fraction | null;
  readonly causes: readonly Cause[];
}

/** The cost as a part of the revenue in percent, as it is shown. */
export function foodCostOf(cost: Fraction | null, revenue: Fraction): string | null {
  if (cost === null || revenue.top <= 0n) return null;
  return percent(divide(times(cost, HUNDRED), revenue));
}

export function deviationOf(foodCost: string | null, target: string | null, revenueWithoutCost: Fraction): string | null {
  if (foodCost === null || target === null || revenueWithoutCost.top !== 0n) return null;
  return percent(minus(fraction(foodCost), fraction(target)));
}

/** What came for nothing has not become dearer. */
function hasEarlierPrice({ earlierPrice }: TakenAmount): boolean {
  return earlierPrice !== null && earlierPrice.cost !== 0n;
}

/** What an item costs more than at the price of 28 days before. */
export function contributionOf({ quantity, cost, earlierPrice }: TakenAmount): Fraction {
  if (earlierPrice === null || earlierPrice.cost === 0n) return NOTHING;
  return minus(fraction(cost), divide(times(fraction(quantity), { top: earlierPrice.cost, bottom: 1n }), { top: earlierPrice.quantity, bottom: 1n }));
}

/** By item: several warehouses of a venue are added up, each at its own prices. */
export function contributionsOf(items: readonly TakenAmount[]): Cause[] {
  const byItem = Map.groupBy(items.filter(hasEarlierPrice), ({ item }) => item);
  return [...byItem].map(([item, own]) => ({ item, contribution: sumOf(own.map(contributionOf)) }));
}

function compareCauses(one: Cause, other: Cause): number {
  const { top } = minus(other.contribution, one.contribution);
  if (top !== 0n) return top > 0n ? 1 : -1;
  return one.item < other.item ? -1 : Number(one.item > other.item);
}

export function exactDay({ target, sales, items }: DayInput): ExactDay {
  const known = sales.flatMap(({ revenue, cost }) => (cost === null ? [] : [{ revenue: fraction(revenue), cost: fraction(cost) }]));
  const revenue = sumOf(sales.map((sale) => fraction(sale.revenue)));
  const cost = known.length === 0 ? null : sumOf(known.map((sale) => sale.cost));
  const revenueWithoutCost = sumOf(sales.flatMap((sale) => (sale.cost === null ? [fraction(sale.revenue)] : [])));
  const foodCost = foodCostOf(cost, revenue);
  const planned = target === null ? null : divide(times(sumOf(known.map((sale) => sale.revenue)), fraction(target)), HUNDRED);
  const overspend = cost === null || planned === null ? null : minus(cost, planned);
  const isCause = ({ contribution }: Cause) => overspend !== null && !isMore(overspend, times(contribution, { top: LEAST_PART, bottom: 1n }));
  const causes = overspend !== null && overspend.top > 0n ? contributionsOf(items).filter(isCause).toSorted(compareCauses) : [];
  return { revenue, cost, revenueWithoutCost, foodCost, deviation: deviationOf(foodCost, target, revenueWithoutCost), overspend, causes };
}

export interface GroupPart {
  readonly target: string | null;
  /** Null: there was no shift that day. */
  readonly day: ExactDay | null;
}
export interface ExactGroup extends Omit<ExactDay, 'causes'> {
  readonly target: string | null;
}

/** All venues of a day together. Null if none of them has had a shift. */
export function exactGroup(parts: readonly GroupPart[]): ExactGroup | null {
  const open = parts.flatMap(({ target, day }) => (day === null ? [] : [{ target, day }]));
  if (open.length === 0) return null;
  const revenue = sumOf(open.map(({ day }) => day.revenue));
  const costs = open.flatMap(({ day }) => day.cost ?? []);
  const cost = costs.length === 0 ? null : sumOf(costs);
  const revenueWithoutCost = sumOf(open.map(({ day }) => day.revenueWithoutCost));
  const overspends = open.flatMap(({ day }) => day.overspend ?? []);
  const earning = open.filter(({ day }) => day.revenue.top !== 0n);
  const isPlanned = revenue.top > 0n && earning.every(({ target }) => target !== null);
  const target = isPlanned ? percent(divide(sumOf(earning.map((part) => times(part.day.revenue, fraction(part.target ?? '0')))), revenue)) : null;
  const foodCost = foodCostOf(cost, revenue);
  return {
    revenue,
    cost,
    revenueWithoutCost,
    foodCost,
    target,
    deviation: deviationOf(foodCost, target, revenueWithoutCost),
    overspend: overspends.length === 0 ? null : sumOf(overspends),
  };
}
