import { z } from 'zod';

import { exactNumberSchema, unitSchema, venueOfThingSchema } from '../stock/stock-schemas.ts';

const itemSchema = z.object({ stockItemId: z.uuid(), name: z.string(), unit: unitSchema });
const namedSchema = z.object({ id: z.uuid(), name: z.string() });
const priceSchema = exactNumberSchema.describe('Roubles for a unit');
const differenceSchema = exactNumberSchema.nullable().describe('Null while nothing has come for the order');

export const suppliersSchema = z
  .object({
    today: z.iso.date().describe('The day in the venue, by the clock of the database'),
    suppliers: z.array(
      namedSchema.extend({
        prices: z
          .array(
            itemSchema.extend({
              id: z.uuid(),
              price: priceSchema,
              validFrom: z.iso.date(),
              validTo: z.iso.date().nullable().describe('The last day, it still belongs to the term. Null: without an end'),
            }),
          )
          .describe('In force today or beginning later, by the name of the item and the first day'),
      }),
    ),
  })
  .meta({ id: 'Suppliers' });

const receiptSchema = z.object({
  documentId: z.uuid(),
  happenedAt: z.iso.datetime(),
  userName: z.string().describe('Who has received the goods. Who corrected a price later is in the audit log'),
});

export const orderSchema = z
  .object({
    id: z.uuid(),
    at: z.iso.datetime().describe('When it was recorded, by the clock of the database'),
    userName: z.string(),
    supplier: namedSchema,
    warehouse: namedSchema.extend({ venueId: venueOfThingSchema }),
    state: z.enum(['waiting', 'received']).describe('Received: something has come for it, maybe not everything'),
    lines: z.array(
      itemSchema.extend({
        quantity: exactNumberSchema,
        agreedPrice: priceSchema.describe('Roubles for a unit, as it was agreed when the order was made'),
        received: exactNumberSchema.describe('By all receipts of the order together'),
        quantityDifference: differenceSchema,
        prices: z
          .array(z.object({ price: priceSchema, quantity: exactNumberSchema, priceDifference: exactNumberSchema }))
          .describe('Every price at which it came, in the order in which they first came'),
        overpaid: differenceSchema,
      }),
    ),
    notOrdered: z
      .array(itemSchema.extend({ received: exactNumberSchema, prices: z.array(z.object({ price: priceSchema, quantity: exactNumberSchema })) }))
      .describe('What came although nobody has ordered it'),
    overpaid: differenceSchema.describe('More than agreed for the ordered items, below 0: less. Null while nothing has come'),
    receipts: z.array(receiptSchema).describe('In the order in which the goods came'),
  })
  .meta({ id: 'PurchaseOrder' });

export const ordersSchema = z.object({ orders: z.array(orderSchema) }).meta({ id: 'PurchaseOrders' });

export const offAgreementSchema = z
  .object({
    receipts: z.array(
      receiptSchema.extend({
        warehouseName: z.string(),
        lines: z.array(z.object({ name: z.string(), unit: unitSchema, quantity: exactNumberSchema, price: priceSchema })),
      }),
    ),
  })
  .meta({ id: 'OffAgreementReceipts' });
