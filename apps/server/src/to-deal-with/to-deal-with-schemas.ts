import { z } from 'zod';

import { STOCK_ITEM_KINDS } from '../database/schema.ts';
import { exactNumberSchema, unitSchema } from '../stock/stock-schemas.ts';
import { cityNameSchema, placeSchema } from '../structure/place-schema.ts';

const itemSchema = placeSchema.extend({ stockItemId: z.uuid(), name: z.string(), unit: unitSchema });

const priceRiseSchema = itemSchema.extend({
  earlierPrice: exactNumberSchema.describe('Roubles for a unit, of the receipt right before the rise. One that does not end is cut after ten places'),
  price: exactNumberSchema.describe('The same of the last receipt. A review sends exactly this text back'),
  extraCost: exactNumberSchema.describe('Roubles: so much less the receipts of the rise would have cost at the earlier price'),
  percent: exactNumberSchema.describe('By how much the price has grown, rounded to one decimal place'),
  since: z.iso.datetime().describe('The moment of the receipt that the rise began with'),
  receipts: z.int().min(1).describe('How many receipts belong to the rise'),
  lastReceiptId: z.uuid(),
  supplierName: z.string().nullable().describe('Of the last receipt. Null if it came for no order'),
});

const belowZeroSchema = itemSchema.extend({
  kind: z.enum(STOCK_ITEM_KINDS),
  quantity: exactNumberSchema.describe('By the books, below zero'),
  since: z.null().describe('Since when it has been below zero without a break. Not told: only the whole history of the item would show it'),
});

const unknownDishesSchema = z.object({
  pointOfSaleName: z.string().nullable().describe('Null if RMS does not know the till'),
  venueId: z.uuid().nullable(),
  venueName: z.string().nullable(),
  cityName: cityNameSchema,
  dishes: z
    .array(
      z.object({
        dishCode: z.string().describe('Empty if the till has told none'),
        dishName: z.string().describe('Empty if the till has told none'),
        quantity: exactNumberSchema.describe('Portions'),
        sum: exactNumberSchema.describe('What the guests have paid, roubles'),
      }),
    )
    .describe('The largest sum first'),
  sum: exactNumberSchema,
  lastDay: z.iso.date().describe('The last accounting day with such a sale'),
});

export const toDealWithSchema = z
  .object({
    priceRises: z.array(priceRiseSchema).optional().describe('Left out for whoever does not see goods receipts. Goods that came more than 10 % dearer within the last 28 days, the largest extra cost first'),
    belowZero: z.array(belowZeroSchema).optional().describe('Left out for whoever does not see the stock. Items with less than nothing on the stock, by name'),
    unknownDishes: z.array(unknownDishesSchema).describe('What the till has sold within the last 28 days and nobody has matched, one for each point of sale, the largest sum first'),
  })
  .meta({ id: 'ToDealWith' });

export const recordedRiseReviewSchema = z.object({ id: z.uuid() }).meta({ id: 'RecordedPriceRiseReview' });
