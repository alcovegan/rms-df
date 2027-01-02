import { ACCESS_LEVELS, DOCUMENT_KINDS, GIVEN_ROLES } from '@rms/domain';
import { z } from 'zod';

import { apiErrorSchema } from '../api-errors.ts';
import { CHANGED_FIELDS, DOCUMENT_ACTIONS, PERSON_FIELDS, STOCK_ITEM_KINDS, STRUCTURE_KINDS, UNITS } from '../database/schema.ts';

export const exactNumberSchema = z.string().regex(/^-?\d+(\.\d+)?$/);
export const unitSchema = z.enum(UNITS);
/** The server always tells it. */
const kindSchema = z.enum(STOCK_ITEM_KINDS).optional().describe('Goods are bought, a preparation is made by the kitchen');

export const stockRowSchema = z
  .object({
    stockItemId: z.uuid(),
    name: z.string(),
    unit: unitSchema,
    kind: kindSchema,
    quantity: exactNumberSchema,
    cost: exactNumberSchema.describe('Roubles for the whole quantity, exact. Below zero together with the quantity: more was sold than there was'),
    averagePrice: exactNumberSchema.nullable().describe('Roubles for a unit, rounded to kopecks. Null for quantity 0. Below zero it is the last one'),
  })
  .meta({ id: 'StockRow' });

const levelSchema = z.enum(ACCESS_LEVELS);
/** So that a page can tell what may be done there. */
export const venueOfThingSchema = z.uuid().nullable().optional().describe('Always there. The venue of the warehouse, null for a warehouse of the whole group');

export const warehousesSchema = z
  .object({
    warehouses: z.array(
      z.object({
        id: z.uuid(),
        name: z.string(),
        venueId: z.uuid().nullable().describe('Null for a warehouse of the whole group'),
        venueName: z.string().nullable().describe('As venueId'),
        levels: z.object({ stock: levelSchema, goods_receipts: levelSchema, purchase_orders: levelSchema }).describe('What the person may do with this warehouse. At least one of them is not none'),
      }),
    ),
  })
  .meta({ id: 'Warehouses' });

export const stockItemsSchema = z
  .object({ stockItems: z.array(z.object({ id: z.uuid(), name: z.string(), unit: unitSchema, kind: kindSchema })) })
  .meta({ id: 'StockItems' });

export const stockSchema = z.object({ items: z.array(stockRowSchema) }).meta({ id: 'Stock' });

/** How much there is and what it is worth. */
const LEFT_OUT = 'Left out for whoever does not see the stock.';

export const recordedSchema = z
  .object({ id: z.uuid(), items: z.array(stockRowSchema).optional().describe(`${LEFT_OUT} The items of the document as they were right after it`) })
  .meta({ id: 'RecordedDocument' });

export const receivedSchema = recordedSchema
  .extend({
    items: z
      .array(
        stockRowSchema.extend({
          countedAfter: z.iso
            .datetime()
            .nullable()
            .optional()
            .describe('When the item was counted last since the goods came: the stock is that of the count then. Null if it was not. Not there if a receipt from an earlier version is repeated'),
        }),
      )
      .optional()
      .describe(`${LEFT_OUT} The items of the receipt as they are right after its recording`),
  })
  .meta({ id: 'RecordedReceipt' });

const amountSchema = z.object({ name: z.string(), unit: unitSchema, quantity: exactNumberSchema });
const priceSchema = exactNumberSchema.describe('Roubles for a unit. Not there for a cooking and a count: nobody has written a price');

const differenceSchema = z.object({
  bookQuantity: exactNumberSchema.describe('What there was by the books right before the count. Below zero: more was sold than there was'),
  quantityDifference: exactNumberSchema.describe('Counted minus the books: below zero something is missing'),
  costDifference: exactNumberSchema.describe('Roubles, exact. Below zero something is missing'),
});

const sheetItemSchema = z.object({ stockItemId: z.uuid(), name: z.string(), unit: unitSchema, kind: kindSchema });

/** Whatever else the server knows of an item is left out of the answer: the person who counts must not learn it. */
export const countSheetSchema = z.object({ items: z.array(sheetItemSchema).describe('By name') }).meta({ id: 'CountSheet' });

/** Whoever counts next may see this answer too, so it says when and never how much. */
export const countedItemsSchema = z
  .object({
    now: z.iso.datetime().describe('The time by which RMS records documents'),
    items: z.array(
      z.object({
        stockItemId: z.uuid(),
        openedAt: z.iso.datetime().nullable().describe('The moment of the opening balance. Null: the item has none'),
        lastCountedAt: z.iso.datetime().nullable().describe('The moment of the last stock count. Null: nobody has counted the item'),
      }),
    ),
  })
  .meta({ id: 'CountedItems' });

export const recordedCountSchema = z
  .object({
    id: z.uuid(),
    items: z.array(stockRowSchema.extend(differenceSchema.shape)).describe('The counted items as they were right after it, by name'),
  })
  .meta({ id: 'RecordedStockCount' });

export const shownCountSchema = z
  .object({
    id: z.uuid(),
    warehouseId: z.uuid(),
    warehouseName: z.string(),
    venueId: venueOfThingSchema,
    happenedAt: z.iso.datetime(),
    userName: z.string(),
    lines: z.array(
      sheetItemSchema.extend({
        lineNumber: z.int(),
        counted: exactNumberSchema,
        ...differenceSchema.shape,
        atRecording: differenceSchema.describe('What the author was told. Something from before the count may have been recorded since'),
      }),
    ),
    shortageCost: exactNumberSchema.describe('Everything that is missing, roubles, not below zero'),
    surplusCost: exactNumberSchema.describe('Everything that is too much, roubles, not below zero'),
  })
  .meta({ id: 'ShownStockCount' });

export const cookedSchema = z
  .object({
    id: z.uuid(),
    cost: exactNumberSchema.describe('The money of this cooking when it was recorded, exact'),
    items: z.array(stockRowSchema).describe('The preparation and all ingredients as they were right after it'),
  })
  .meta({ id: 'RecordedCooking' });

export const cookingRefusalSchema = apiErrorSchema
  .extend({
    shortages: z
      .array(
        amountSchema.omit({ quantity: true }).extend({
          stockItemId: z.uuid(),
          needed: exactNumberSchema,
          available: exactNumberSchema.describe('The most that could be taken at that moment'),
        }),
      )
      .optional()
      .describe('Only with the error "not_enough"'),
  })
  .meta({ id: 'CookingRefusal' });

export const correctedSchema = z
  .object({
    id: z.uuid(),
    items: z
      .array(stockRowSchema.extend({ averagePriceBefore: exactNumberSchema.nullable() }))
      .optional()
      .describe(`${LEFT_OUT} Everything whose cost has changed, also what was made of the goods`),
  })
  .meta({ id: 'RecordedCorrection' });

export const documentSchema = z
  .object({
    id: z.uuid(),
    kind: z.enum(DOCUMENT_KINDS),
    version: z.int().describe('The one in force'),
    warehouseName: z.string(),
    venueId: venueOfThingSchema,
    happenedAt: z.iso.datetime(),
    userName: z.string().describe('Who recorded the document. Who corrected it later is in the audit log'),
    preparation: amountSchema.optional().describe('Only of a cooking: what it has made'),
    lines: z.array(amountSchema.extend({ lineNumber: z.int(), price: priceSchema.optional() })),
  })
  .meta({ id: 'Document' });

const entrySchema = z.object({
  id: z.uuid(),
  at: z.iso.datetime().describe('When it was recorded, by the clock of the database'),
  userName: z.string(),
});
const totalSchema = exactNumberSchema.describe('Roubles, an exact number as text');
const receiptCountSchema = z.int().min(0);

const documentEntrySchema = entrySchema.extend({
  action: z.enum(DOCUMENT_ACTIONS),
  documentId: z.uuid(),
  happenedAt: z.iso.datetime(),
  warehouseName: z.string(),
  venueId: venueOfThingSchema,
  preparation: amountSchema.optional().describe('Only of a cooking: what it has made'),
  purchase: z
    .object({ supplierName: z.string() })
    .nullable()
    .optional()
    .describe('Only of a goods receipt: from whom the goods were ordered, null for an off-agreement purchase. Not there if nobody was asked about an order'),
  lines: z.array(
    amountSchema.extend({
      price: priceSchema.optional(),
      previousPrice: exactNumberSchema.optional().describe('Only of a corrected price'),
      // Only of a count, as they were when it was recorded.
      ...differenceSchema.partial().shape,
    }),
  ),
});

const recipeEntrySchema = entrySchema.extend({
  action: z.literal('recipe_recorded'),
  preparation: amountSchema.optional().describe('What comes out of the recipe. A recipe of a dish has "dish" instead'),
  dish: z.object({ name: z.string(), portions: exactNumberSchema }).optional(),
  validFrom: z.iso.date(),
  lines: z.array(amountSchema),
});

const shiftEntrySchema = entrySchema.extend({
  action: z.literal('shift_corrected'),
  userName: z.null().describe('The till has done it and no person'),
  shift: z.object({ id: z.uuid(), number: z.int(), accountingDay: z.iso.date().nullable() }),
  total: totalSchema,
  previousTotal: totalSchema,
  receiptCount: receiptCountSchema,
  previousReceiptCount: receiptCountSchema,
  lines: z.array(z.never()),
});

const auditedSupplierSchema = z.object({ name: z.string() });

const agreedPriceEntrySchema = entrySchema.extend({
  action: z.literal('agreed_price_recorded'),
  supplier: auditedSupplierSchema,
  item: amountSchema.omit({ quantity: true }),
  price: exactNumberSchema.describe('Roubles for a unit'),
  validFrom: z.iso.date(),
  validTo: z.iso.date().nullable().describe('The last day, it still belongs to the term. Null: without an end'),
  lines: z.array(z.never()),
});

const orderEntrySchema = entrySchema.extend({
  action: z.literal('purchase_order_recorded'),
  supplier: auditedSupplierSchema,
  warehouseName: z.string(),
  lines: z.array(amountSchema.extend({ price: exactNumberSchema.describe('The agreed one, roubles for a unit') })),
});

const targetEntrySchema = entrySchema.extend({
  action: z.literal('food_cost_target_recorded'),
  venue: z.object({ id: z.uuid(), name: z.string() }),
  percent: exactNumberSchema,
  previousPercent: exactNumberSchema.nullable().describe('In force until then. Null for the first one of the venue'),
  validFrom: z.iso.date(),
  lines: z.array(z.never()),
});

const shortageReviewEntrySchema = entrySchema.extend({
  action: z.literal('shortage_reviewed'),
  lines: z.array(
    amountSchema.extend({
      stockItemId: z.uuid(),
      cost: exactNumberSchema.describe('Roubles, exact, as it was when somebody has reviewed it'),
      warehouseName: z.string(),
      countedAt: z.iso.datetime(),
    }),
  ),
});

const priceRiseReviewEntrySchema = entrySchema.extend({
  action: z.literal('price_rise_reviewed'),
  lines: z
    .array(
      amountSchema.omit({ quantity: true }).extend({
        stockItemId: z.uuid(),
        warehouseName: z.string(),
        earlierPrice: exactNumberSchema.describe('Roubles for a unit'),
        price: exactNumberSchema.describe('Roubles for a unit. The next price is compared with it'),
        extraCost: exactNumberSchema.describe('Roubles: by how much the receipts were dearer until then'),
      }),
    )
    .describe('The rises as they were when somebody has reviewed them'),
});

const additionEntrySchema = entrySchema.extend({
  action: z.literal('structure_added'),
  kind: z.enum(STRUCTURE_KINDS),
  name: z.string(),
  cityName: z.string().optional().describe('This and the next three only of a venue'),
  address: z.string().optional(),
  brandNames: z.array(z.string()).readonly().optional(),
  warehouseName: z.string().optional(),
  umbrellaBrandName: z.string().nullable().optional().describe('Only of a brand. Null: it belongs to no other one'),
  venueName: z.string().nullable().optional().describe('Only of a warehouse. Null: it belongs to the whole group'),
  legalEntityName: z.string().optional().describe('Only of a warehouse'),
  lines: z.array(z.never()),
});

const changeEntrySchema = entrySchema.extend({
  action: z.literal('structure_changed'),
  kind: z.enum(STRUCTURE_KINDS),
  name: z.string().describe('The one before'),
  changes: z.array(z.object({ field: z.enum(CHANGED_FIELDS), from: z.string().nullable(), to: z.string().nullable() })).readonly().describe('Only what is different, in names'),
  lines: z.array(z.never()),
});

const byCommandSchema = z.literal(true).optional().describe('A command on the server has done it. The author is the person themself then');

const personEntrySchema = entrySchema.extend({
  action: z.literal('user_added'),
  name: z.string(),
  position: z.string(),
  phone: z.string(),
  byCommand: byCommandSchema,
  lines: z.array(z.never()),
});

const personChangeEntrySchema = entrySchema.extend({
  action: z.literal('user_changed'),
  name: z.string().describe('The one before'),
  changes: z.array(z.object({ field: z.enum(PERSON_FIELDS), from: z.string().nullable().describe('Null: there was no phone'), to: z.string().nullable() })).readonly().describe('Only what is different'),
  byCommand: byCommandSchema,
  lines: z.array(z.never()),
});

const invitationEntrySchema = entrySchema.extend({
  action: z.literal('invitation_given'),
  name: z.string().describe('Whom the link was given to'),
  byCommand: byCommandSchema,
  lines: z.array(z.never()),
});

const auditedRoleSchema = z
  .object({ role: z.enum(GIVEN_ROLES), wholeGroup: z.boolean(), cityNames: z.array(z.string()).readonly(), venueNames: z.array(z.string()).readonly() })
  .nullable()
  .describe('Names as they were at that moment, and only those of places that the reader sees. Null: the person did not have this role, or it worked in none of the venues of the reader');

const roleEntrySchema = entrySchema.extend({
  action: z.literal('role_changed').describe('One role of a person was added, taken or got other places'),
  userId: z.uuid().describe('Whose role it is'),
  name: z.string(),
  earlier: auditedRoleSchema,
  now: auditedRoleSchema,
  byCommand: byCommandSchema,
  lines: z.array(z.never()),
});

const passwordEntrySchema = entrySchema.extend({
  action: z.literal('password_set').describe('The person has chosen it with a link'),
  lines: z.array(z.never()),
});

export const auditLogSchema = z
  .object({
    entries: z
      .array(z.discriminatedUnion('action', [documentEntrySchema, recipeEntrySchema, shiftEntrySchema, agreedPriceEntrySchema, orderEntrySchema, targetEntrySchema, shortageReviewEntrySchema, priceRiseReviewEntrySchema, additionEntrySchema, changeEntrySchema, personEntrySchema, personChangeEntrySchema, invitationEntrySchema, passwordEntrySchema, roleEntrySchema]))
      .describe('The last recorded first'),
    hasOlder: z.boolean().describe('Whether there are entries before the last one here'),
  })
  .meta({ id: 'AuditLog' });
