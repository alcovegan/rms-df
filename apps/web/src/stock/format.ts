import type { ExactNumber } from '../lib/exact-number.ts';
import { formatMoney } from '../lib/format.ts';
import { type Unit, unitNames } from './units.ts';

const NO_BREAK_SPACE = '\u00A0';
const RUSSIAN = 'ru-RU';

const quantityFormat = new Intl.NumberFormat(RUSSIAN, { maximumFractionDigits: 3 });
const LEAST_SHOWN = '0.001';
const ZERO = /^-?0+(\.0+)?$/;
/** An average price always has its kopecks. */
const averageFormat = new Intl.NumberFormat(RUSSIAN, { style: 'currency', currency: 'RUB' });

/** «меньше 0,001 кг» */
export function formatLessThanShown(unit: Unit): string {
  return `меньше${NO_BREAK_SPACE}${quantityFormat.format(LEAST_SHOWN)}${NO_BREAK_SPACE}${unitNames[unit]}`;
}

/** «14,5 кг», at most three decimal places. What is too little for them is not nothing: «меньше 0,001 кг». */
export function formatQuantity(quantity: ExactNumber, unit: Unit): string {
  const isTooLittle = [quantityFormat.format('0'), quantityFormat.format('-0')].includes(quantityFormat.format(quantity)) && !ZERO.test(quantity);
  if (!isTooLittle) return `${quantityFormat.format(quantity)}${NO_BREAK_SPACE}${unitNames[unit]}`;
  // «−меньше» would be no word.
  return isBelowZero(quantity) ? `минус${NO_BREAK_SPACE}${formatLessThanShown(unit)}` : formatLessThanShown(unit);
}

/** More was sold than there was. */
export function isBelowZero(quantity: ExactNumber): boolean {
  return quantity.startsWith('-') && !ZERO.test(quantity);
}

/** «353,10 ₽/кг» */
export function formatAveragePrice(price: ExactNumber, unit: Unit): string {
  return `${averageFormat.format(price)}/${unitNames[unit]}`;
}

/** A price as somebody has written it: «360 ₽/кг». */
export function formatPrice(price: ExactNumber, unit: Unit): string {
  return `${formatMoney(price)}/${unitNames[unit]}`;
}
