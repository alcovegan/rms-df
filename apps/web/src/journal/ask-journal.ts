import { z } from 'zod';

import { askServer, type ServerAnswer } from '../lib/ask-server.ts';
import { exactNumberSchema } from '../lib/exact-number.ts';
import { unitSchema } from '../stock/units.ts';

const amountSchema = z.object({ name: z.string(), unit: unitSchema, quantity: exactNumberSchema });
const priceSchema = z.object({ price: exactNumberSchema });
const factsSchema = z.object({
  id: z.string(),
  /** When it was recorded. */
  at: z.iso.datetime(),
  userName: z.string(),
});
const documentSchema = factsSchema.extend({ documentId: z.string(), happenedAt: z.iso.datetime(), warehouseName: z.string() });

const entrySchema = z.discriminatedUnion('action', [
  documentSchema.extend({
    action: z.enum(['goods_receipt_recorded', 'stocktake_recorded']),
    lines: z.array(amountSchema.extend(priceSchema.shape)),
  }),
  documentSchema.extend({
    action: z.literal('price_corrected'),
    /** Only those that have changed. */
    lines: z.array(amountSchema.extend({ ...priceSchema.shape, previousPrice: exactNumberSchema })),
  }),
  /** The lines are what has been taken. Nobody has written prices. */
  documentSchema.extend({ action: z.literal('cooking_recorded'), preparation: amountSchema, lines: z.array(amountSchema) }),
  /** Belongs to no warehouse and to no moment. */
  factsSchema.extend({
    action: z.literal('recipe_recorded'),
    /** What comes out of it: either of the two. */
    preparation: amountSchema.optional(),
    dish: z.object({ name: z.string(), portions: exactNumberSchema }).optional(),
    validFrom: z.iso.date(),
    lines: z.array(amountSchema),
  }),
  /** The till has changed a shift that was closed. No person has done it. */
  factsSchema.extend({
    action: z.literal('shift_corrected'),
    userName: z.null(),
    shift: z.object({ id: z.string(), number: z.int(), accountingDay: z.iso.date().nullable() }),
    total: exactNumberSchema,
    previousTotal: exactNumberSchema,
    receiptCount: z.int(),
    previousReceiptCount: z.int(),
    lines: z.array(z.never()),
  }),
]);
const journalSchema = z.object({
  /** The newest first. */
  entries: z.array(entrySchema),
  /** Whether there are entries before the last one here. */
  hasOlder: z.boolean().default(false),
});

export type JournalEntry = z.infer<typeof entrySchema>;
export type JournalLine = JournalEntry['lines'][number];

/** Some neighbouring entries of the journal. */
export interface JournalPart {
  readonly entries: readonly JournalEntry[];
  readonly hasOlder: boolean;
}

/** The latest entries, or those before the entry with the given id. */
export function askJournal(request: typeof fetch, before?: string): Promise<ServerAnswer<JournalPart>> {
  const older = before === undefined ? '' : `?before=${encodeURIComponent(before)}`;
  return askServer(request, `/api/audit-log${older}`, journalSchema);
}
