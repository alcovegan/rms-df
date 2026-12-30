import { decimal, KOPECK_DECIMAL_PLACES, sumOf } from '@rms/domain';

import type { ExactNumber } from '../lib/exact-number.ts';
import { formatCalculatedMoney } from '../lib/format.ts';
import { toExactNumber } from '../stock/entered-document.ts';
import { worthTexts as texts } from './texts.ts';

/** More than nothing, and still nothing in kopecks. */
export function isLessThanKopeck(cost: ExactNumber): boolean {
  const exact = decimal(cost);
  return exact.isMoreThan('0') && !exact.roundedTo(KOPECK_DECIMAL_PLACES).isMoreThan('0');
}

/** «282,48 ₽». Undefined if it is worth nothing: goods that came for nothing are only a quantity. */
export function describeWorth(cost: ExactNumber): string | undefined {
  if (!decimal(cost).isMoreThan('0')) return undefined;
  return isLessThanKopeck(cost) ? texts.lessThanKopeck : formatCalculatedMoney(cost);
}

/** «на 282,48 ₽», «на сумму меньше копейки» */
export function describeForWorth(cost: ExactNumber): string | undefined {
  const worth = describeWorth(cost);
  if (worth === undefined) return undefined;
  return `${isLessThanKopeck(cost) ? texts.forSum : texts.for} ${worth}`;
}

/** «Выбрано 2 на 312,48 ₽», of what each of them is worth. Undefined if nothing is chosen. */
export function describeChoice(costs: readonly ExactNumber[]): string | undefined {
  if (costs.length === 0) return undefined;
  const worth = describeForWorth(toExactNumber(sumOf(costs.map(decimal))));
  return [texts.chosen, costs.length, worth ?? []].flat().join(' ');
}
