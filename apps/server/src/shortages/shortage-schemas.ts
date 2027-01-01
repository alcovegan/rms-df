import { z } from 'zod';

import { STOCK_ITEM_KINDS } from '../database/schema.ts';
import { exactNumberSchema, unitSchema } from '../stock/stock-schemas.ts';
import { placeSchema } from '../structure/place-schema.ts';

const missingMoneySchema = exactNumberSchema.describe('Roubles, exact, never below zero');

const surplusSchema = z.object({ quantity: exactNumberSchema, at: z.iso.datetime() }).nullable();

const shortageSchema = z.object({
  countId: z.uuid().describe('The last count of the shortage: counts of at most 12 hours are one'),
  stockItemId: z.uuid(),
  name: z.string(),
  unit: unitSchema,
  kind: z.enum(STOCK_ITEM_KINDS),
  quantity: exactNumberSchema.describe('So much is missing, above zero. A review sends exactly this text back'),
  cost: missingMoneySchema,
  countedAt: z.iso.datetime(),
  userName: z.string().describe('Who has counted'),
  since: z
    .object({ at: z.iso.datetime(), isFirst: z.boolean().describe('Nobody had counted the item before: it is the moment of its first document') })
    .describe('It has gone missing after that moment'),
  countsTogether: z.int().min(1).describe('How many counts were put together. Each of them has found another quantity of its own'),
  previousSurplus: surplusSchema.describe('The count before it has found so much more than the books: maybe a wrong number was typed then'),
  nextSurplus: surplusSchema.describe('The same for the count after it: maybe the goods were found again. Nothing is set off'),
  reviewedBefore: z
    .object({ quantity: exactNumberSchema, userName: z.string(), at: z.iso.datetime() })
    .nullable()
    .describe('It was reviewed, and then something from before the count came late. What was missing then'),
});

export const shortagesSchema = z
  .object({
    cost: missingMoneySchema,
    lastCountAt: z.iso.datetime().nullable().describe('Null: nobody has ever counted'),
    lastCounts: z
      .array(z.object({ venueId: z.uuid().nullable().describe('Null: the warehouses of the whole group'), at: z.iso.datetime() }))
      .describe('The last count of each venue in which somebody has ever counted, the newest first'),
    warehouses: z
      .array(placeSchema.extend({ cost: missingMoneySchema, items: z.array(shortageSchema) }))
      .describe('The largest money first, warehouses and items'),
  })
  .meta({ id: 'Shortages' });

export const recordedReviewSchema = z.object({ id: z.uuid() }).meta({ id: 'RecordedShortageReview' });
