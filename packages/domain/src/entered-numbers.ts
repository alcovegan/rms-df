import { decimal } from './decimal.ts';

/** What a number in a document may be. The page tells a person about a mistake, the server refuses it. */
export interface NumberRule {
  readonly decimalPlaces: number;
  /** The number has to be less than that. */
  readonly limit: string;
  readonly isZeroAllowed: boolean;
}

export type NumberProblem = 'missing' | 'not_a_number' | 'negative' | 'zero' | 'too_many_places' | 'too_large';

const QUANTITY = { decimalPlaces: 3, limit: '1000000' } as const;
export const RECEIVED_QUANTITY: NumberRule = { ...QUANTITY, isZeroAllowed: false };
export const COUNTED_QUANTITY: NumberRule = { ...QUANTITY, isZeroAllowed: true };
/** Of a recipe, taken and made, and what has come out of a cooking. */
export const RECIPE_QUANTITY: NumberRule = { ...QUANTITY, isZeroAllowed: false };
/** Roubles for a unit. Goods may come for nothing. */
export const PRICE: NumberRule = { decimalPlaces: 2, limit: '10000000', isZeroAllowed: true };
/** Agreed with a supplier: nobody agrees to get something for nothing. */
export const AGREED_PRICE: NumberRule = { ...PRICE, isZeroAllowed: false };
/** Percent of the revenue. 100 itself is still allowed, and there is nothing between it and the limit. */
export const FOOD_COST_TARGET: NumberRule = { decimalPlaces: 1, limit: '100.1', isZeroAllowed: false };

const NUMBER = /^(-?)\d+(?:\.(\d+))?$/;

/** What is wrong with the text of a number, or nothing if it is right. */
export function findNumberProblem(text: string, { decimalPlaces, limit, isZeroAllowed }: NumberRule): NumberProblem | undefined {
  if (text === '') return 'missing';
  const [isNumber, sign, places = ''] = NUMBER.exec(text) ?? [];
  if (isNumber === undefined) return 'not_a_number';
  if (sign === '-') return 'negative';
  if (places.length > decimalPlaces) return 'too_many_places';
  const number = decimal(text);
  if (!decimal(limit).isMoreThan(number)) return 'too_large';
  return number.isMoreThan('0') || isZeroAllowed ? undefined : 'zero';
}
