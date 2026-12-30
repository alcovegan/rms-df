import { decimal } from '@rms/domain';

import { PRICE_RISES_ADDRESS, SHIFTS_ADDRESS, STOCK_ADDRESS, venueDayAddress } from '../addresses.ts';
import type { ExactNumber } from '../lib/exact-number.ts';
import { formatMoney, formatPlainPercent, formatPortions } from '../lib/format.ts';
import { listNames } from '../shifts/cost-reason.ts';
import { describeWorth } from '../shortages/describe-shortage.ts';
import { formatQuantity } from '../stock/format.ts';
import type { BelowZero, PriceRise, ToDealWith, UnknownDishes } from './ask-to-deal-with.ts';
import { describePrices, keyOfRise } from './describe-rise.ts';
import { rowTexts as texts } from './texts.ts';

/** One thing that is worth a look. */
export interface Row {
  readonly key: string;
  readonly kind: 'dearer' | 'below-zero' | 'unknown-dishes';
  readonly heading: string;
  readonly text: string;
  /** The warehouse or the venue. */
  readonly place: string;
  /** Undefined if nobody knows what it is worth. */
  readonly money?: ExactNumber;
  /** Where something can be done about it. */
  readonly address: string;
  /** The page of the stock shows this one. */
  readonly warehouseId?: string;
}

function describeDearer(rise: PriceRise): Row {
  const { name, percent, extraCost, receipts, warehouseName } = rise;
  return {
    key: `dearer/${keyOfRise(rise)}`,
    kind: 'dearer',
    heading: `${texts.dearer} ${formatPlainPercent(percent)}: ${name}`,
    text: `${describePrices(rise)}. ${receipts === 1 ? texts.oneReceipt : texts.severalReceipts} ${describeWorth(extraCost)}.`,
    place: warehouseName,
    money: extraCost,
    address: PRICE_RISES_ADDRESS,
  };
}

function describeBelowZero({ warehouseId, stockItemId, warehouseName, name, unit, kind, quantity }: BelowZero): Row {
  // The minus of Intl is a hyphen: too short beside digits.
  const shown = formatQuantity(quantity, unit).replace('-', '−');
  return {
    key: `below-zero/${warehouseId}/${stockItemId}`,
    kind: 'below-zero',
    heading: `${name}: ${texts.belowZero}`,
    text: `${shown}. ${kind === 'preparation' ? texts.forgottenCooking : texts.forgottenReceipt}`,
    place: warehouseName,
    address: STOCK_ADDRESS,
    warehouseId,
  };
}

const plurals = new Intl.PluralRules('ru-RU');
const dishWords: Readonly<Partial<Record<Intl.LDMLPluralRule, string>>> = { one: 'блюдо', few: 'блюда', many: 'блюд' };

function describeUnknown({ pointOfSaleName, venueId, venueName, dishes, sum, lastDay }: UnknownDishes, index: number): Row {
  const [first] = dishes;
  const only = dishes.length === 1 ? first : undefined;
  const what = only ? only.dishName === '' ? texts.namelessDish : `${texts.dish} «${only.dishName}»` : `${dishes.length}\u00A0${dishWords[plurals.select(dishes.length)] ?? ''} ${texts.fromTill}`;
  const names = only ? '' : `${listNames(dishes.map(({ dishName }) => dishName || texts.namelessDish))}. `;
  const portions = only && decimal(only.quantity).isMoreThan('0') ? [formatPortions(only.quantity)] : [];
  // What was given away or only returned has brought in nothing: then no sum is told, and no zero.
  const isWorth = describeWorth(sum) !== undefined;
  const revenue = isWorth ? [texts.worth, formatMoney(sum)] : [];
  const sold = portions.length + revenue.length > 0 ? [texts.sold, ...portions, ...revenue].join(' ') : texts.wasSold;
  return {
    // Two tills that RMS does not know have nothing of their own.
    key: `unknown-dishes/${index}`,
    kind: 'unknown-dishes',
    heading: `${texts.notKnown} ${what}`,
    text: `${names}${sold}, ${texts.notCosted}`,
    place: venueName ?? pointOfSaleName ?? texts.unknownTill,
    ...(isWorth && { money: sum }),
    address: venueId === null ? SHIFTS_ADDRESS : venueDayAddress(venueId, lastDay),
  };
}

function compareMoney({ money: one }: Row, { money: other }: Row): number {
  if (one === undefined || other === undefined) return Number(one === undefined) - Number(other === undefined);
  return Number(decimal(other).isMoreThan(one)) - Number(decimal(one).isMoreThan(other));
}

/** The largest money first, whatever it is, and then what has none. */
export function toRows({ priceRises, belowZero, unknownDishes }: Pick<ToDealWith, 'priceRises' | 'belowZero' | 'unknownDishes'>): Row[] {
  return [...priceRises.map(describeDearer), ...unknownDishes.map(describeUnknown), ...belowZero.map(describeBelowZero)].toSorted(compareMoney);
}
