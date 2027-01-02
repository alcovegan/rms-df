import { z } from 'zod';

import { STOCK_ITEM_KINDS } from '../database/schema.ts';
import { DISH_PROBLEMS } from '../sales/shift-details.ts';
import { soldDishSchema, takenItemSchema } from '../sales/shift-route.ts';
import { exactNumberSchema, unitSchema } from '../stock/stock-schemas.ts';
import { exchangeSchema, shiftSchema } from '../till/shifts-route.ts';

const daySchema = z.iso.date();
const countSchema = z.int().min(0);
const roublesSchema = exactNumberSchema.describe('Roubles, exact');
const targetSchema = exactNumberSchema.nullable().describe('The food cost target of that day in percent. Null: nobody has set one');

const figuresSchema = z.object({
  state: z.enum(['calculated', 'calculating']).describe('"calculating": the costs of a shift are on their way, and until then nothing is said about costs'),
  shiftCount: countSchema,
  openShiftCount: countSchema.describe('Those that are still going on. They count too'),
  receiptCount: countSchema,
  revenue: roublesSchema.nullable().describe('Roubles, exact. Null without a shift, which is not a revenue of 0'),
  comparedRevenue: roublesSchema.nullable().describe('Of the same weekday a week before. Null if there was no shift'),
  cost: roublesSchema.nullable().describe('The sum of the known costs. Null if none is known'),
  foodCost: exactNumberSchema.nullable().describe('The cost in percent of the whole revenue, at most one decimal place'),
  revenueWithoutCost: roublesSchema.nullable().describe('Revenue of the sales whose cost is not known'),
  overspend: roublesSchema.nullable().describe('What the products have cost more than the target allows, below 0: less. Only of the sales whose cost is known'),
  deviation: exactNumberSchema.nullable().describe('The food cost minus the target, in percentage points. Null if a part of the revenue has no cost'),
});

const causeSchema = z.object({
  stockItemId: z.uuid(),
  name: z.string(),
  unit: unitSchema,
  kind: z.enum(STOCK_ITEM_KINDS),
  contribution: roublesSchema.describe('The part of the overspend that comes from the item having become dearer in 28 days'),
  averagePrice: exactNumberSchema.describe('Roubles for a unit, on that day'),
  earlierAveragePrice: exactNumberSchema.describe('Roubles for a unit, 28 days before'),
});
const causesSchema = z.array(causeSchema).describe('Only of an overspend: items that explain at least a fifth of it, the largest first');

const chartDaysSchema = z
  .array(figuresSchema.pick({ state: true, revenue: true, foodCost: true, revenueWithoutCost: true, overspend: true }).extend({ day: daySchema, target: targetSchema }))
  .describe('28 days, the oldest first');

const groupFiguresSchema = figuresSchema.extend({ target: targetSchema.describe('Of the whole revenue. Null if a venue with a revenue has none') });
const partSchema = groupFiguresSchema.extend({
  venueIds: z.array(z.uuid()).describe('The venues that it is made of now, in the order of `venues`. They are the same for all its days'),
  days: chartDaysSchema,
});
const PARTS_IN_ORDER = 'The largest overspend first, then those without one by name';

export const morningSchema = z
  .object({
    day: daySchema.describe('Yesterday in the venues, by the clock of the database'),
    comparedDay: daySchema.describe('The same weekday a week before'),
    exchange: exchangeSchema,
    group: groupFiguresSchema.describe('All venues that the person sees together'),
    venues: z
      .array(
        figuresSchema.extend({
          id: z.uuid(),
          name: z.string(),
          cityId: z.uuid(),
          city: z.string(),
          brandNames: z.array(z.string()).describe('Of the brands that work there on the day, or today if none did then'),
          hasTill: z.boolean().describe('Whether a till takes from one of its warehouses'),
          target: targetSchema,
          hasEarlierTarget: z.boolean().describe('Whether a target begins before the day. If not, one that is set now counts for all earlier days too'),
          causes: causesSchema,
          unknownCosts: z.array(
            z.object({
              problem: z.enum(DISH_PROBLEMS),
              revenue: roublesSchema,
              dishNames: z.array(z.string()).describe('As the till calls them, the largest revenue first'),
              missing: z
                .array(z.object({ stockItemId: z.uuid(), name: z.string(), warehouseName: z.string() }))
                .describe('What had no price yet when a part of the portions was sold, by name, once for every warehouse. Empty for any other problem'),
            }),
          ),
          days: chartDaysSchema,
        }),
      )
      .describe('The largest overspend first, then those without one by name'),
    cities: z
      .array(partSchema.extend({ id: z.uuid(), name: z.string() }))
      .describe(`Every city with a venue. Each says "calculating" only for its own venues. All of them together are the group. ${PARTS_IN_ORDER}`),
    brands: z
      .array(
        partSchema.extend({
          id: z.string().describe('The ids of its brands in lower case, sorted and joined with "+". "none" without a brand'),
          brands: z.array(z.object({ id: z.uuid(), name: z.string() })).describe('By name'),
        }),
      )
      .describe(`One for every set of brands: the venues in which exactly these brands work. All of them together are the group. ${PARTS_IN_ORDER}`),
    unassigned: z.object({ shiftCount: countSchema, revenue: roublesSchema }).describe('Shifts of the day that belong to no venue. They are in no other sum. Only somebody with a role for the whole group is told of them, for the others there are none'),
    days: chartDaysSchema,
  })
  .meta({ id: 'Morning' });

const documentSchema = z.object({
  id: z.uuid(),
  kind: z.enum(['goods_receipt', 'stocktake', 'cooking']),
  happenedAt: z.iso.datetime(),
  userName: z.string().describe('Who recorded it. Who corrected it later is in the audit log'),
  quantity: exactNumberSchema,
  price: exactNumberSchema.nullable().describe('Roubles for a unit, in force now. Null for a cooking'),
  ingredients: z.array(z.object({ name: z.string(), unit: unitSchema, quantity: exactNumberSchema })).describe('Only of a cooking'),
});

export const venueDaySchema = figuresSchema
  .extend({
    venue: z.object({ id: z.uuid(), name: z.string() }),
    day: daySchema,
    target: targetSchema,
    causes: causesSchema,
    shifts: z.array(shiftSchema).describe('In the order of opening'),
    dishes: z
      .array(soldDishSchema.extend({ overspend: roublesSchema.nullable().describe('Null if the cost of a part of the portions is not known') }))
      .describe('One for every code and name over all shifts, the largest sum first'),
    items: z
      .array(
        takenItemSchema.extend({
          averagePrice: exactNumberSchema.describe('Roubles for a unit'),
          documents: z.array(documentSchema).optional().describe('This and the next one are left out for whoever does not see goods receipts. What has brought the item into the warehouse before its last sale of the day, the newest first, at most 10'),
          hasEarlierDocuments: z.boolean().optional(),
        }),
      )
      .describe('What the sales with a known cost have taken, the largest cost first'),
  })
  .meta({ id: 'VenueDay' });

export const dishSalesSchema = z
  .object({
    count: countSchema.describe('All of them'),
    sales: z
      .array(
        z.object({
          shiftId: z.uuid(),
          shiftNumber: z.int(),
          soldAt: z.iso.datetime(),
          receiptNumbers: z.array(z.int()).describe('Without receipts that have no number'),
          quantity: exactNumberSchema.describe('Portions'),
          sum: roublesSchema,
          cost: roublesSchema.nullable(),
        }),
      )
      .describe('The newest first, at most 200'),
  })
  .meta({ id: 'DishSales' });
