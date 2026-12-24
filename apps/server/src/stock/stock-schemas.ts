import { z } from 'zod';

import { AUDIT_ACTIONS, UNITS } from '../database/schema.ts';

const exactNumberSchema = z.string().regex(/^-?\d+(\.\d+)?$/);
const unitSchema = z.enum(UNITS);

export const stockRowSchema = z
  .object({
    stockItemId: z.uuid(),
    name: z.string(),
    unit: unitSchema,
    quantity: exactNumberSchema,
    cost: exactNumberSchema.describe('Roubles for the whole quantity, exact'),
    averagePrice: exactNumberSchema.nullable().describe('Roubles for a unit, rounded to kopecks. Null for quantity 0'),
  })
  .meta({ id: 'StockRow' });

export const warehousesSchema = z
  .object({
    warehouses: z.array(
      z.object({ id: z.uuid(), name: z.string(), venueName: z.string().nullable().describe('Null for a warehouse of the whole group') }),
    ),
  })
  .meta({ id: 'Warehouses' });

export const stockItemsSchema = z
  .object({ stockItems: z.array(z.object({ id: z.uuid(), name: z.string(), unit: unitSchema })) })
  .meta({ id: 'StockItems' });

export const stockSchema = z.object({ items: z.array(stockRowSchema) }).meta({ id: 'Stock' });

export const recordedSchema = z
  .object({ id: z.uuid(), items: z.array(stockRowSchema).describe('The items of the document as they were right after it') })
  .meta({ id: 'RecordedDocument' });

export const auditLogSchema = z
  .object({
    entries: z
      .array(
        z.object({
          id: z.uuid(),
          at: z.iso.datetime().describe('When it was recorded, by the clock of the database'),
          userName: z.string(),
          action: z.enum(AUDIT_ACTIONS),
          documentId: z.uuid(),
          happenedAt: z.iso.datetime(),
          warehouseName: z.string(),
          lines: z.array(z.object({ name: z.string(), unit: unitSchema, quantity: exactNumberSchema, price: exactNumberSchema })),
        }),
      )
      .describe('The last recorded first'),
  })
  .meta({ id: 'AuditLog' });
