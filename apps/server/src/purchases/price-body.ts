import { AGREED_PRICE, type Decimal, decimal } from '@rms/domain';
import { z } from 'zod';

import { daySchema, idSchema, numberSchema } from '../stock/document-body.ts';

export const agreedPriceSchema = z
  .object({
    id: idSchema.describe('Made by the phone. The same price sent again has the same id'),
    supplierId: idSchema,
    stockItemId: idSchema.describe('Goods. A preparation is made and not bought'),
    price: numberSchema(AGREED_PRICE).describe('Roubles for a unit, above 0'),
    validFrom: daySchema.describe('A day in the venue, in the past or in the future'),
    validTo: daySchema.nullable().describe('The last day, it still belongs to the term. Null: without an end'),
  })
  .refine(({ validFrom, validTo }) => validTo === null || validTo >= validFrom, { error: 'A price cannot end before it begins' })
  .meta({ id: 'NewAgreedPrice' });

/** What an agreement says, whoever keeps it. */
export interface AgreedPriceContent {
  readonly supplierId: string;
  readonly stockItemId: string;
  readonly price: Decimal;
  /** Both `YYYY-MM-DD`. */
  readonly validFrom: string;
  readonly validTo: string | null;
  readonly authorId: string;
}

export interface AgreedPriceToRecord extends AgreedPriceContent {
  readonly id: string;
}

export function toAgreedPrice({ price, ...body }: z.output<typeof agreedPriceSchema>, authorId: string): AgreedPriceToRecord {
  return { ...body, price: decimal(price), authorId };
}

/** Whether a price is the same one sent again. Values count, not how they are written. */
export function isSameAgreedPrice(one: AgreedPriceContent, other: AgreedPriceContent): boolean {
  return (
    one.supplierId === other.supplierId &&
    one.stockItemId === other.stockItemId &&
    one.price.toString() === other.price.toString() &&
    one.validFrom === other.validFrom &&
    one.validTo === other.validTo &&
    one.authorId === other.authorId
  );
}
