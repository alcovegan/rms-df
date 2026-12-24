import type { ExactNumber } from '../lib/exact-number.ts';
import { formatMoney } from '../lib/format.ts';
import { type Unit, unitNames } from './units.ts';

const NO_BREAK_SPACE = '\u00A0';
const RUSSIAN = 'ru-RU';

const quantityFormat = new Intl.NumberFormat(RUSSIAN, { maximumFractionDigits: 3 });
/** An average price always has its kopecks. */
const averageFormat = new Intl.NumberFormat(RUSSIAN, { style: 'currency', currency: 'RUB' });

/** «14,5 кг» */
export function formatQuantity(quantity: ExactNumber, unit: Unit): string {
  return `${quantityFormat.format(quantity)}${NO_BREAK_SPACE}${unitNames[unit]}`;
}

/** «353,10 ₽/кг» */
export function formatAveragePrice(price: ExactNumber, unit: Unit): string {
  return `${averageFormat.format(price)}/${unitNames[unit]}`;
}

/** A price as somebody has written it: «360 ₽/кг». */
export function formatPrice(price: ExactNumber, unit: Unit): string {
  return `${formatMoney(price)}/${unitNames[unit]}`;
}
