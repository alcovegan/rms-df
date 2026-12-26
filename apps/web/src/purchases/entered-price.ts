import { AGREED_PRICE, findNumberProblem, type NumberProblem } from '@rms/domain';
import { z } from 'zod';

import { type DayMistake, findDayMistake } from '../forms/entered-day.ts';
import { toNumberText } from '../forms/entered-number.ts';
import type { Choices } from '../stock/ask-stock.ts';
import type { Supplier } from './ask-suppliers.ts';

/** What a person has chosen and typed, right or wrong. Nothing chosen is an empty text. */
export const enteredPriceSchema = z.object({
  userId: z.string(),
  supplierId: z.string(),
  stockItemId: z.string(),
  price: z.string(),
  /** Null until the person touches it: then it means today, whenever the form is sent. Empty while it is not complete. */
  validFrom: z.string().nullable(),
  /** Empty: without an end. */
  validTo: z.string(),
});
export type EnteredPrice = z.infer<typeof enteredPriceSchema>;

export const priceBodySchema = z.object({
  id: z.string(),
  supplierId: z.string(),
  stockItemId: z.string(),
  price: z.string(),
  validFrom: z.string(),
  validTo: z.string().nullable(),
});
export type PriceBody = z.infer<typeof priceBodySchema>;

export interface PriceMistakes {
  readonly isUserMissing: boolean;
  readonly isSupplierMissing: boolean;
  readonly isItemMissing: boolean;
  readonly price?: NumberProblem;
  readonly validFrom?: DayMistake;
  readonly validTo?: DayMistake | 'beforeFirst';
  readonly count: number;
}

/** Everything that keeps the price from being sent. */
export function findPriceMistakes(
  entered: EnteredPrice,
  { users, stockItems }: Pick<Choices, 'users' | 'stockItems'>,
  suppliers: readonly Pick<Supplier, 'id'>[],
  today: string,
  /** Only a part of the last day is filled in. It looks like none at all, and then the price would have no end. */
  isEndIncomplete = false,
): PriceMistakes {
  const isUserMissing = !users.some(({ id }) => id === entered.userId);
  const isSupplierMissing = !suppliers.some(({ id }) => id === entered.supplierId);
  const isItemMissing = !stockItems.some(({ id, kind }) => id === entered.stockItemId && kind !== 'preparation');
  const price = findNumberProblem(toNumberText(entered.price), AGREED_PRICE);
  const firstDay = entered.validFrom ?? today;
  const validFrom = entered.validFrom === null ? undefined : findDayMistake(entered.validFrom);
  const isBeforeFirst = entered.validTo !== '' && !validFrom && entered.validTo < firstDay;
  const hasEnd = entered.validTo !== '' || isEndIncomplete;
  const validTo = hasEnd ? (findDayMistake(entered.validTo) ?? (isBeforeFirst ? 'beforeFirst' : undefined)) : undefined;
  const count = [isUserMissing, isSupplierMissing, isItemMissing, price, validFrom, validTo].filter(Boolean).length;
  return { isUserMissing, isSupplierMissing, isItemMissing, ...(price && { price }), ...(validFrom && { validFrom }), ...(validTo && { validTo }), count };
}

/** Only for a price without mistakes. */
export function toPriceBody(id: string, { supplierId, stockItemId, price, validFrom, validTo }: EnteredPrice, today: string): PriceBody {
  return { id, supplierId, stockItemId, price: toNumberText(price), validFrom: validFrom ?? today, validTo: validTo === '' ? null : validTo };
}
