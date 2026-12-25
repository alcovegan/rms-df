import type { ExactNumber } from '../lib/exact-number.ts';
import { formatLessThanShown, formatQuantity } from '../stock/format.ts';
import type { Unit } from '../stock/units.ts';
import { cookingTexts } from './texts.ts';

export interface Lack {
  readonly needed: ExactNumber;
  readonly available: ExactNumber;
  readonly unit: Unit;
}

/**
 * «не хватает», only for something that is lacking. If both amounts look the same to a person, it also says by how much:
 * they are rounded to the same thousandth, so less than one is missing.
 */
export function describeLack({ needed, available, unit }: Lack): string {
  const looksTheSame = formatQuantity(needed, unit) === formatQuantity(available, unit);
  return looksTheSame ? `${cookingTexts.lacking} ${formatLessThanShown(unit)}` : cookingTexts.lacking;
}
