import { decimal, roundToKopecks } from '@rms/domain';

import type { ExactNumber } from '../lib/exact-number.ts';
import { formatMoney } from '../lib/format.ts';
import { toExactNumber } from '../stock/entered-document.ts';
import { formatQuantity } from '../stock/format.ts';
import type { Unit } from '../stock/units.ts';
import type { NotOrderedItem, Order, OrderLine } from './ask-orders.ts';
import { differenceTexts as texts } from './texts.ts';

/** `less` stands for everything that has not come, `more` for what came on top. */
export type DifferenceKind = 'less' | 'more' | 'dearer' | 'cheaper' | 'sum';
export interface Difference {
  readonly kind: DifferenceKind;
  /** A whole sentence: its sign and colour only repeat it. */
  readonly text: string;
}

const ZERO = '0';

function signOf(number: ExactNumber): -1 | 0 | 1 {
  if (decimal(number).isMoreThan(ZERO)) return 1;
  return decimal(ZERO).isMoreThan(number) ? -1 : 0;
}

function withoutSign(number: ExactNumber): ExactNumber {
  return toExactNumber(decimal(number).absolute());
}

/** Less than half a kopeck would look like nothing. */
function isSeen(amount: ExactNumber): boolean {
  return roundToKopecks(decimal(amount)).absolute().isMoreThan(ZERO);
}

/** «на 95 ₽» */
function byMoney(amount: ExactNumber): string {
  return isSeen(amount) ? `${texts.by}\u00A0${formatMoney(withoutSign(amount))}` : texts.lessThanKopeck;
}

/** «1,25 кг по 200 ₽» */
function describePart({ quantity, price }: { readonly quantity: ExactNumber; readonly price: ExactNumber }, unit: Unit): string {
  return `${formatQuantity(quantity, unit)} ${texts.at}\u00A0${formatMoney(price)}`;
}

function describeQuantity({ received, quantityDifference, unit }: OrderLine): Difference[] {
  if (quantityDifference === null || signOf(quantityDifference) === 0) return [];
  if (!hasCome({ received })) return [{ kind: 'less', text: texts.notCome }];
  const isLess = signOf(quantityDifference) < 0;
  const quantity = formatQuantity(withoutSign(quantityDifference), unit);
  return [{ kind: isLess ? 'less' : 'more', text: `${texts.cameBy} ${quantity} ${isLess ? texts.less : texts.more}` }];
}

/** The money comes from the server, for all prices of the item together. So with one other price it belongs to that one. */
function describePrices({ prices, overpaid, unit }: OrderLine): Difference[] {
  const others = prices.filter(({ priceDifference }) => signOf(priceDifference) !== 0);
  if (overpaid === null || others.length === 0) return [];
  const isOnlyOne = others.length === 1;
  const differences = others.map((part): Difference => {
    const isDearer = signOf(part.priceDifference) > 0;
    const perUnit = `${isDearer ? texts.dearer : texts.cheaper} ${texts.by}\u00A0${formatMoney(withoutSign(part.priceDifference))} ${texts.per}\u00A0${texts.perUnit[unit]}`;
    const which = prices.length > 1 ? `: ${describePart(part, unit)}` : '';
    const total = isOnlyOne ? `, ${texts.total} ${byMoney(overpaid)}` : '';
    return { kind: isDearer ? 'dearer' : 'cheaper', text: `${perUnit}${which}${total}` };
  });
  if (isOnlyOne) return differences;
  const sign = signOf(overpaid);
  if (sign !== 0 && !isSeen(overpaid)) return differences;
  const together = sign === 0 ? texts.togetherSame : `${sign > 0 ? texts.togetherDearer : texts.togetherCheaper}, ${texts.total} ${byMoney(overpaid)}`;
  return [...differences, { kind: 'sum', text: together }];
}

/** What an ordered item differs in. Nothing if it came as agreed, or while nothing has come for the order at all. */
export function describeLine(line: OrderLine): Difference[] {
  return [...describeQuantity(line), ...describePrices(line)];
}

export function describeNotOrdered({ received, prices, unit }: NotOrderedItem): Difference {
  const parts = prices.map((part) => describePart(part, unit)).join(', ');
  const isOnePrice = prices.length === 1;
  return { kind: 'more', text: `${texts.notOrdered} ${isOnePrice ? parts : `${formatQuantity(received, unit)}: ${parts}`}` };
}

export function isAsAgreed({ state, lines, notOrdered }: Order): boolean {
  return state === 'received' && notOrdered.length === 0 && lines.every((line) => describeLine(line).length === 0);
}

/** Undefined if at most one item came at another price: its own words have told the sum already. Nor is less than a kopeck told. */
export function describeOrderSum({ lines, overpaid }: Order): string | undefined {
  const others = lines.filter(({ prices }) => prices.some(({ priceDifference }) => signOf(priceDifference) !== 0));
  if (overpaid === null || others.length < 2) return undefined;
  const sign = signOf(overpaid);
  if (sign === 0) return texts.orderSame;
  if (!isSeen(overpaid)) return undefined;
  return `${texts.orderSum} ${byMoney(overpaid)} ${sign > 0 ? texts.more : texts.less}, ${texts.thanAgreed}`;
}

/** Whether a part of the item is here already, by any receipt of the order. */
export function hasCome({ received }: Pick<OrderLine, 'received'>): boolean {
  return signOf(received) > 0;
}

/** Whether something of the order can still come. */
export function isLacking({ lines }: Pick<Order, 'lines'>): boolean {
  return findLacking(lines).length > 0;
}

/** The items that have not come completely. All of them while the order waits. */
export function findLacking(lines: readonly OrderLine[]): OrderLine[] {
  return lines.filter(({ quantityDifference }) => quantityDifference === null || signOf(quantityDifference) < 0);
}
