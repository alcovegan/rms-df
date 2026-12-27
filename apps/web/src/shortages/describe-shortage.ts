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
  /** Everything that is missing there. */
  readonly inWarehouse: readonly Shortage[];
}

/** Of all warehouses together, the largest money first. */
export function largestOf({ warehouses }: Pick<Shortages, 'warehouses'>, count: number): PlacedShortage[] {
  const all = warehouses.flatMap(({ warehouseName, items }) => items.map((shortage) => ({ shortage, warehouseName, inWarehouse: items })));
  const compare = ({ shortage: { cost: one } }: PlacedShortage, { shortage: { cost: other } }: PlacedShortage): number => {
    if (decimal(one).isMoreThan(other)) return -1;
    return decimal(other).isMoreThan(one) ? 1 : 0;
  };
  return all.toSorted(compare).slice(0, count);
}

/** A smaller surplus explains nothing, a tenth of the shortage may. */
const LEAST_PART = '10';
const SHOWN_PLACES = 3;

function isTold({ quantity }: Pick<Shortage, 'quantity'>, surplus: Shortage['previousSurplus'] | undefined): surplus is NonNullable<Shortage['previousSurplus']> {
  if (!surplus) return false;
  const exact = decimal(surplus.quantity);
  return !decimal(quantity).isMoreThan(exact.times(LEAST_PART)) && exact.roundedTo(SHOWN_PLACES).isMoreThan('0');
}

/** One of its surpluses stands beside another open shortage too: it can make up for one of them at most, and nobody knows for which. */
function sharesSurplus({ stockItemId, previousSurplus, nextSurplus }: Shortage, inWarehouse: readonly Shortage[]): boolean {
  return inWarehouse.some(
    (other) =>
      other.stockItemId === stockItemId &&
      ((previousSurplus !== null && other.nextSurplus?.at === previousSurplus.at) || (nextSurplus && other.previousSurplus?.at === nextSurplus.at)),
  );
}

/** «не хватает 0,8 кг»: what is left of the shortage after the surpluses that the page tells. */
function describeRest({ quantity, unit }: Shortage, surpluses: readonly { readonly quantity: ExactNumber }[]): string {
  const rest = surpluses.reduce((left, surplus) => left.minus(surplus.quantity), decimal(quantity));
  return rest.isMoreThan('0') ? `${texts.missing} ${formatQuantity(rest.toString() as ExactNumber, unit)}` : texts.nothingMissing;
}

/** Beside the quantity on the morning screen: it may be much less, or nothing, together with the counts around it. */
export function describeTogether(shortage: Shortage, inWarehouse: readonly Shortage[]): string | undefined {
  const { previousSurplus, nextSurplus } = shortage;
  const [previous, next] = [isTold(shortage, previousSurplus), isTold(shortage, nextSurplus)];
  if ((!previous && !next) || sharesSurplus(shortage, inWarehouse)) return undefined;
  const others = previous && next ? texts.withBoth : previous ? texts.withPrevious : texts.withNext;
  return `${texts.together} ${others} ${describeRest(shortage, [previousSurplus, nextSurplus].filter((one) => isTold(shortage, one)))}.`;
}

function describeSurpluses(shortage: Shortage, inWarehouse: readonly Shortage[], now: Date): string | undefined {
  const { previousSurplus, nextSurplus, unit } = shortage;
  const told = [
    { count: texts.previousCount, surplus: previousSurplus },
    { count: texts.nextCount, surplus: nextSurplus },
  ].flatMap(({ count, surplus }) => (isTold(shortage, surplus) ? [{ count, ...surplus }] : []));
  if (told.length === 0) return undefined;
  const today = localDayOf(now.toISOString());
  const each = told.map(({ count, at, quantity }) => `${count} ${formatCalendarDay(localDayOf(at), today)}, ${texts.wasMore} ${formatQuantity(quantity, unit)} ${texts.thanBooks}`);
  const together = sharesSurplus(shortage, inWarehouse) ? [] : [`${texts.together} ${describeRest(shortage, told)}.`];
  return [...each, ...together, texts.maybe].join(' ');
}

/** What RMS knows beside the numbers: counts around it that have found too much, and an earlier review. */
export function describeHints(shortage: Shortage, inWarehouse: readonly Shortage[], now: Date): string[] {
  const { reviewedBefore, unit } = shortage;
  const surpluses = describeSurpluses(shortage, inWarehouse, now);
  const reviewed =
    reviewedBefore &&
    `${texts.changed} ${formatQuantity(reviewedBefore.quantity, unit)}. ${texts.reviewed} ${formatDayAndTime(reviewedBefore.at, now)}, ${reviewedBefore.userName}.`;
  return [surpluses, reviewed].flatMap((hint) => hint ?? []);
}

const plurals = new Intl.PluralRules('ru-RU');

/** Why the result of the last count says something else. Undefined if it is the only one. */
export function describeCounts({ countsTogether = 1 }: Pick<Shortage, 'countsTogether'>): string | undefined {
  if (countsTogether < 2) return undefined;
  const form = plurals.select(countsTogether);
  const words = form === 'one' ? 'подсчёт, сделанный' : form === 'few' ? 'подсчёта, сделанных' : 'подсчётов, сделанных';
  return `Сложили ${countsTogether} ${words} в пределах 12 часов. В итоге каждого число своё.`;
}
