import { decimal, KOPECK_DECIMAL_PLACES } from '@rms/domain';

import type { ExactNumber } from '../lib/exact-number.ts';
import { formatCalculatedMoney, formatCalendarDay, formatDayAndTime, localDayOf } from '../lib/format.ts';
import { formatQuantity } from '../stock/format.ts';
import type { Shortage, Shortages } from './ask-shortages.ts';
import { shortageTexts as texts } from './texts.ts';

/** «282,48 ₽». Undefined if it is worth nothing: goods that came for nothing are only a quantity. */
export function describeWorth(cost: ExactNumber): string | undefined {
  const exact = decimal(cost);
  if (!exact.isMoreThan('0')) return undefined;
  return exact.roundedTo(KOPECK_DECIMAL_PLACES).isMoreThan('0') ? formatCalculatedMoney(cost) : texts.lessThanKopeck;
}

/** Since the count before, by the clock of the reader. What both days have in common is said once. */
export function describePeriod({ since, countedAt }: Pick<Shortage, 'since' | 'countedAt'>, now: Date): string {
  const [first, last, today] = [localDayOf(since.at), localDayOf(countedAt), localDayOf(now.toISOString())];
  const end = formatCalendarDay(last, today);
  if (since.isFirst) return `${texts.fromBeginning} ${formatCalendarDay(first, today)}`;
  if (first === last) return `${texts.onDay} ${end}`;
  const [year, month, day] = first.split('-');
  const isOneYear = last.startsWith(`${year}-`);
  const beginning = last.startsWith(`${year}-${month}-`) ? String(Number(day)) : formatCalendarDay(first, isOneYear ? last : today);
  return `${texts.from} ${beginning} ${texts.to} ${end}`;
}

export interface PlacedShortage {
  readonly shortage: Shortage;
  readonly warehouseName: string;
}

/** Of all warehouses together, the largest money first. */
export function largestOf({ warehouses }: Pick<Shortages, 'warehouses'>, count: number): PlacedShortage[] {
  const all = warehouses.flatMap(({ warehouseName, items }) => items.map((shortage) => ({ shortage, warehouseName })));
  const compare = ({ shortage: { cost: one } }: PlacedShortage, { shortage: { cost: other } }: PlacedShortage): number => {
    if (decimal(one).isMoreThan(other)) return -1;
    return decimal(other).isMoreThan(one) ? 1 : 0;
  };
  return all.toSorted(compare).slice(0, count);
}

/** The only two things that RMS knows beside the numbers. Neither is a guess at a reason. */
export function describeHints({ previousSurplus, reviewedBefore, quantity, unit }: Shortage, now: Date): string[] {
  const hints: string[] = [];
  if (previousSurplus) hints.push(`${texts.surplusBefore} ${formatQuantity(previousSurplus.quantity, unit)} ${texts.thanBooks}`);
  if (reviewedBefore) {
    const isSame = decimal(reviewedBefore.quantity).toString() === decimal(quantity).toString();
    const who = `${texts.reviewed} ${formatDayAndTime(reviewedBefore.at, now)}, ${reviewedBefore.userName}.`;
    hints.push(isSame ? `${texts.backWithAnother} ${who}` : `${texts.changed} ${formatQuantity(reviewedBefore.quantity, unit)}. ${who}`);
  }
  return hints;
}
