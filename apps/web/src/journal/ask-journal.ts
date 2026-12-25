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
    /** What comes out. */
    preparation: amountSchema,
    validFrom: z.iso.date(),
    lines: z.array(amountSchema),
  }),
]);
const journalSchema = z.object({ entries: z.array(entrySchema) });

export type JournalEntry = z.infer<typeof entrySchema>;
export type JournalLine = JournalEntry['lines'][number];

/** The newest first. */
export function askJournal(request: typeof fetch): Promise<ServerAnswer<{ entries: JournalEntry[] }>> {
  return askServer(request, '/api/audit-log', journalSchema);
}
