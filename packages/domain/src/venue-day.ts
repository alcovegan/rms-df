import { type Decimal, decimal } from './decimal.ts';
import { type DatedRecipe, recipeInForce } from './recipes.ts';
import { KOPECK_DECIMAL_PLACES } from './rounding.ts';
import type { UndividedPrice } from './stock.ts';
import { sumOf } from './sums.ts';

/*
 * What a venue has taken in on a day, what the products have cost, and what that is compared with the target. Exact all the
 * way: only percentages are rounded, because a person has to be able to subtract what they see.
 */

const PERCENT_DECIMAL_PLACES = 1;
const PRICE_DECIMAL_PLACES = 10;
const HUNDRED = '100';
const HUNDREDTH = '0.01';
const ZERO = decimal('0');

/** Of a day, of a shift or of a dish. */
export interface DaySums {
  /** Of everything, whether its cost is known or not. */
  readonly revenue: Decimal;
  /** The sum of the known costs. Undefined if none is known. */
  readonly cost: Decimal | undefined;
  readonly revenueWithoutCost: Decimal;
}

export interface DayFigures extends DaySums {
  /** The cost in percent of the whole revenue. */
  readonly foodCost: Decimal | undefined;
  /** In percentage points, above zero if the food cost is above the target. Undefined if a part of the revenue has no cost: the food cost is too low then. */
  readonly deviation: Decimal | undefined;
  /** How much the products have cost more than the target allows. Only of the sales whose cost is known. */
  readonly overspend: Decimal | undefined;
}

export function sumUpDays(all: readonly DaySums[]): DaySums {
  const costs = all.flatMap(({ cost }) => cost ?? []);
  return {
    revenue: sumOf(all.map(({ revenue }) => revenue)),
    cost: costs.length === 0 ? undefined : sumOf(costs),
    revenueWithoutCost: sumOf(all.map(({ revenueWithoutCost }) => revenueWithoutCost)),
  };
}

/** Of the sales whose cost is known. */
export function knownRevenueOf({ revenue, revenueWithoutCost }: Pick<DaySums, 'revenue' | 'revenueWithoutCost'>): Decimal {
  return revenue.minus(revenueWithoutCost);
}

/** One decimal place, exactly half away from zero. Nobody can tell a part of nothing. */
export function foodCostOf(cost: Decimal | undefined, revenue: Decimal): Decimal | undefined {
  if (!cost || !revenue.isMoreThan(ZERO)) return undefined;
  return cost.timesFraction(HUNDRED, revenue, PERCENT_DECIMAL_PLACES, 'half_away_from_zero');
}

/** `revenue`: only what was paid for the things that have cost so much. */
export function overspendOf(cost: Decimal | undefined, revenue: Decimal, target: Decimal | undefined): Decimal | undefined {
  return cost && target && cost.minus(revenue.times(target).times(HUNDREDTH));
}

function compareWithTarget(foodCost: Decimal | undefined, target: Decimal | undefined, revenueWithoutCost: Decimal): Decimal | undefined {
  const isComplete = !revenueWithoutCost.absolute().isMoreThan(ZERO);
  return foodCost && target && isComplete ? foodCost.minus(target) : undefined;
}

export function figuresOfDay(sums: DaySums, target: Decimal | undefined): DayFigures {
  const foodCost = foodCostOf(sums.cost, sums.revenue);
  return { ...sums, foodCost, deviation: compareWithTarget(foodCost, target, sums.revenueWithoutCost), overspend: overspendOf(sums.cost, knownRevenueOf(sums), target) };
}

export interface VenueFigures {
  readonly figures: DayFigures;
  readonly target: Decimal | undefined;
}

/** The part of the revenue that all venues together may spend on products. Undefined if one that has a revenue has no target. */
function targetOfGroup(venues: readonly VenueFigures[], revenue: Decimal): Decimal | undefined {
  const earning = venues.filter(({ figures }) => figures.revenue.absolute().isMoreThan(ZERO));
  const allowed = earning.flatMap(({ figures, target }) => (target ? figures.revenue.times(target) : []));
  if (allowed.length < earning.length || !revenue.isMoreThan(ZERO)) return undefined;
  return sumOf(allowed).timesFraction('1', revenue, PERCENT_DECIMAL_PLACES, 'half_away_from_zero');
}

/** Several venues on one day. What one of them has saved counts against what another one has overspent. */
export function figuresOfGroup(venues: readonly VenueFigures[]): DayFigures & { readonly target: Decimal | undefined } {
  const sums = sumUpDays(venues.map(({ figures }) => figures));
  const overspends = venues.flatMap(({ figures }) => figures.overspend ?? []);
  const target = targetOfGroup(venues, sums.revenue);
  const foodCost = foodCostOf(sums.cost, sums.revenue);
  return {
    ...sums,
    foodCost,
    target,
    deviation: compareWithTarget(foodCost, target, sums.revenueWithoutCost),
    overspend: overspends.length === 0 ? undefined : sumOf(overspends),
  };
}

/** What the sales with a known cost have taken of an item out of one warehouse. */
export interface TakenItem {
  readonly stockItemId: string;
  readonly quantity: Decimal;
  readonly cost: Decimal;
  /** The last average price there 28 days before. Undefined if no document had touched the item yet. */
  readonly earlierPrice: UndividedPrice | undefined;
}

/** An item that has become dearer and explains a part of an overspend. */
export interface Cause {
  readonly stockItemId: string;
  readonly contribution: Decimal;
  /** Both of what was taken where there was a price then: their difference times the quantity is the contribution. */
  readonly averagePrice: Decimal;
  readonly earlierAveragePrice: Decimal;
}

/** A cause gives at least a fifth of the overspend. */
const LEAST_PART = '5';
/**
 * A price may be a fraction without an end. Every warehouse is calculated with so many places and the sum is rounded to
 * fewer of them, so that three thirds are a whole again and an exact fifth is one.
 */
const FRACTION_DECIMAL_PLACES = 28;
const CONTRIBUTION_DECIMAL_PLACES = 18;

type ComparedItem = TakenItem & { readonly earlierPrice: UndividedPrice };

/** What came for nothing then has not become dearer, it has got a price. */
function hasEarlierPrice(item: TakenItem): item is ComparedItem {
  return item.earlierPrice !== undefined && item.earlierPrice.cost.isMoreThan(ZERO) && item.quantity.isMoreThan(ZERO);
}

function toCause(stockItemId: string, taken: readonly ComparedItem[]): Cause {
  const quantity = sumOf(taken.map((one) => one.quantity));
  const cost = sumOf(taken.map((one) => one.cost));
  const earlierCost = sumOf(
    taken.map((one) => one.quantity.timesFraction(one.earlierPrice.cost, one.earlierPrice.quantity, FRACTION_DECIMAL_PLACES, 'half_away_from_zero')),
  );
  const priceOf = (money: Decimal): Decimal => money.timesFraction('1', quantity, PRICE_DECIMAL_PLACES, 'half_away_from_zero');
  return { stockItemId, contribution: cost.minus(earlierCost).roundedTo(CONTRIBUTION_DECIMAL_PLACES), averagePrice: priceOf(cost), earlierAveragePrice: priceOf(earlierCost) };
}

function compareCauses(one: Cause, other: Cause): number {
  if (one.contribution.isMoreThan(other.contribution)) return -1;
  if (other.contribution.isMoreThan(one.contribution)) return 1;
  return one.stockItemId < other.stockItemId ? -1 : 1;
}

/** Whether the item could be a cause, whatever its price was: it cannot have become dearer by more than all of its money. */
export function mayBeCause(cost: Decimal, overspend: Decimal): boolean {
  return !overspend.isMoreThan(cost.times(LEAST_PART));
}

/** The largest first. Only an overspend has causes: a day that was cheaper than planned needs no explanation. */
export function findCauses(overspend: Decimal | undefined, taken: readonly TakenItem[]): Cause[] {
  if (!overspend?.isMoreThan(ZERO)) return [];
  const byItem = Map.groupBy(taken.filter(hasEarlierPrice), ({ stockItemId }) => stockItemId);
  return [...byItem]
    .map(([stockItemId, own]) => toCause(stockItemId, own))
    .filter(({ contribution }) => mayBeCause(contribution, overspend))
    .toSorted(compareCauses);
}

/** The one in force on the day. The very first one counts for the days before it too: nobody had planned anything else. */
export function foodCostTargetOn<T extends DatedRecipe>(targets: readonly T[], day: string): T | undefined {
  const firstDay = targets.map(({ validFrom }) => validFrom).toSorted()[0];
  return firstDay === undefined ? undefined : recipeInForce(targets, day > firstDay ? day : firstDay);
}

/** By how many percent something is more than before, one decimal place. Undefined if there was nothing before. */
export function changeInPercent(now: Decimal, before: Decimal): Decimal | undefined {
  return before.isMoreThan(ZERO) ? now.minus(before).timesFraction(HUNDRED, before, PERCENT_DECIMAL_PLACES, 'half_away_from_zero') : undefined;
}

/** What a guest has paid on the average, in kopecks. */
export function averageReceipt(revenue: Decimal, receiptCount: number): Decimal | undefined {
  return receiptCount > 0 ? revenue.timesFraction('1', String(receiptCount), KOPECK_DECIMAL_PLACES, 'half_away_from_zero') : undefined;
}
