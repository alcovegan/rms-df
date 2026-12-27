import { averageReceipt, changeInPercent, decimal, KOPECK_DECIMAL_PLACES, knownRevenueOf } from '@rms/domain';

import type { ExactNumber } from '../lib/exact-number.ts';
import { toExactNumber } from '../stock/entered-document.ts';

/** 1: more than nothing, -1: less. Nothing is what a person would read as nothing. */
export type Sign = 1 | 0 | -1;

function signOf(number: ExactNumber, decimalPlaces: number): Sign {
  const shown = decimal(number).roundedTo(decimalPlaces);
  if (shown.isMoreThan('0')) return 1;
  return decimal('0').isMoreThan(shown) ? -1 : 0;
}

export function signOfMoney(amount: ExactNumber): Sign {
  return signOf(amount, KOPECK_DECIMAL_PLACES);
}

const PERCENT_DECIMAL_PLACES = 1;

export function signOfPercent(percent: ExactNumber): Sign {
  return signOf(percent, PERCENT_DECIMAL_PLACES);
}

export function withoutSign(number: ExactNumber): ExactNumber {
  return toExactNumber(decimal(number).absolute());
}

/** Undefined if there was nothing to compare with. */
export function findChange(revenue: ExactNumber, comparedRevenue: ExactNumber | null): ExactNumber | undefined {
  const change = comparedRevenue === null ? undefined : changeInPercent(decimal(revenue), decimal(comparedRevenue));
  return change && toExactNumber(change);
}

export function findAverageReceipt(revenue: ExactNumber, receiptCount: number): ExactNumber | undefined {
  const average = averageReceipt(decimal(revenue), receiptCount);
  return average && toExactNumber(average);
}

/** What the dishes with a known cost have brought in. */
export function findKnownRevenue(revenue: ExactNumber, revenueWithoutCost: ExactNumber): ExactNumber {
  return toExactNumber(knownRevenueOf({ revenue: decimal(revenue), revenueWithoutCost: decimal(revenueWithoutCost) }));
}

/** The part of the revenue whose cost is not known. Undefined if there is none, or if nobody can tell yet. */
export function findMissingPart(revenueWithoutCost: ExactNumber | null): ExactNumber | undefined {
  return revenueWithoutCost === null || signOfMoney(revenueWithoutCost) === 0 ? undefined : revenueWithoutCost;
}
