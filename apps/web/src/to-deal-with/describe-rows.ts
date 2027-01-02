import { decimal } from '@rms/domain';

import { PRICE_RISES_ADDRESS, SHIFTS_ADDRESS, stockAddress, venueDayAddress } from '../addresses.ts';
import type { ExactNumber } from '../lib/exact-number.ts';
import { formatPlainPercent, formatPortions } from '../lib/format.ts';
import { describePlace, listPlace } from '../reviews/place.ts';
import { describeForWorth } from '../reviews/worth.ts';
import { listNames } from '../shifts/cost-reason.ts';
import type { Where } from '../session/person-context.ts';
import { formatQuantity } from '../stock/format.ts';
import type { BelowZero, PriceRise, ToDealWith, UnknownDishes } from './ask-to-deal-with.ts';
import { describeExtraCost, describePrices, keyOfRise } from './describe-rise.ts';
import { rowTexts as texts } from './texts.ts';

/** One thing that is worth a look. */
export interface Row {
  readonly key: string;
  readonly kind: 'dearer' | 'below-zero' | 'unknown-dishes';
  readonly heading: string;
  readonly text: string;
  /** Warehouse or till, venue and city. */
  readonly place: string;
  /** Undefined if nobody knows what it is worth. */
  readonly money?: ExactNumber;
  /** Where something can be done about it. */
  readonly address: string;
  /** The venue that it is about. */
  readonly where: Where;
}

function describeDearer(rise: PriceRise, address: string): Row {
  const { name, percent, extraCost, receipts } = rise;
  const { words, amount } = describeExtraCost(extraCost);
  return {
    key: `dearer/${keyOfRise(rise)}`,
    kind: 'dearer',
    heading: `${texts.dearer} ${formatPlainPercent(percent)}: ${name}`,
    text: `${describePrices(rise)}. ${receipts === 1 ? texts.oneReceipt : texts.severalReceipts} ${words} ${amount}.`,
    place: describePlace(rise),
    money: extraCost,
    address,
    where: rise.venueId,
  };
}

function describeBelowZero({ warehouseId, stockItemId, name, unit, kind, quantity, ...place }: BelowZero): Row {
  // The minus of Intl is a hyphen: too short beside digits.
  const shown = formatQuantity(quantity, unit).replace('-', '−');
  return {
    key: `below-zero/${warehouseId}/${stockItemId}`,
    kind: 'below-zero',
    heading: `${name}: ${texts.belowZero}`,
    text: `${shown}. ${kind === 'preparation' ? texts.forgottenCooking : texts.forgottenReceipt}`,
    place: describePlace(place),
    address: stockAddress(warehouseId),
    where: place.venueId,
  };
}

const plurals = new Intl.PluralRules('ru-RU');
const dishWords: Readonly<Partial<Record<Intl.LDMLPluralRule, string>>> = { one: 'блюдо', few: 'блюда', many: 'блюд' };

/** «блюдо «Том-ям», код 00031»: whoever matches the dish needs the code. */
function nameDish({ dishCode, dishName }: UnknownDishes['dishes'][number]): string {
  const name = dishName === '' ? texts.namelessDish : `${texts.dish} «${dishName}»`;
  return dishCode === '' ? name : `${name}, ${texts.code}\u00A0${dishCode}`;
}

function describeUnknown({ pointOfSaleName, venueId, venueName, cityName, dishes, sum, lastDay }: UnknownDishes, index: number): Row {
  const [first] = dishes;
  const only = dishes.length === 1 ? first : undefined;
  const what = only ? nameDish(only) : `${dishes.length}\u00A0${dishWords[plurals.select(dishes.length)] ?? ''} ${texts.fromTill}`;
  const names = only ? '' : `${listNames(dishes.map(({ dishName }) => dishName || texts.namelessDish))}. `;
  const portions = only && decimal(only.quantity).isMoreThan('0') ? [formatPortions(only.quantity)] : [];
  // What was given away or only returned has brought in nothing: then no sum is told, and no zero.
  const revenue = describeForWorth(sum);
  const amounts = [...portions, revenue ?? []].flat();
  const sold = amounts.length > 0 ? [texts.sold, ...amounts].join(' ') : texts.wasSold;
  return {
    // Two tills that RMS does not know have nothing of their own.
    key: `unknown-dishes/${index}`,
    kind: 'unknown-dishes',
    heading: `${texts.notKnown} ${what}`,
    text: `${names}${sold}, ${texts.notCosted} ${texts.tellSomebody}`,
    place: listPlace(pointOfSaleName ?? texts.unknownTill, venueName, cityName),
    ...(revenue !== undefined && { money: sum }),
    address: venueId === null ? SHIFTS_ADDRESS : venueDayAddress(venueId, lastDay),
    where: venueId,
  };
}

function compareMoney({ money: one }: Row, { money: other }: Row): number {
  if (one === undefined || other === undefined) return Number(one === undefined) - Number(other === undefined);
  return Number(decimal(other).isMoreThan(one)) - Number(decimal(one).isMoreThan(other));
}

/** The largest money first, whatever it is, and then what has none. `risesAddress`: the list with exactly these dearer goods. */
export function toRows({ priceRises, belowZero, unknownDishes }: Pick<ToDealWith, 'priceRises' | 'belowZero' | 'unknownDishes'>, risesAddress: string = PRICE_RISES_ADDRESS): Row[] {
  return [...priceRises.map((rise) => describeDearer(rise, risesAddress)), ...unknownDishes.map(describeUnknown), ...belowZero.map(describeBelowZero)].toSorted(compareMoney);
}
