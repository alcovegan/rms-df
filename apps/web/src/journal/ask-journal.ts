import { z } from 'zod';

import { askServer, type ServerAnswer } from '../lib/ask-server.ts';
import { exactNumberSchema } from '../lib/exact-number.ts';
import { unitSchema } from '../stock/units.ts';

const entrySchema = z.object({
  id: z.string(),
  /** When it was recorded. */
  at: z.iso.datetime(),
  userName: z.string(),
  action: z.enum(['goods_receipt_recorded', 'stocktake_recorded']),
  happenedAt: z.iso.datetime(),
  warehouseName: z.string(),
  lines: z.array(z.object({ name: z.string(), unit: unitSchema, quantity: exactNumberSchema, price: exactNumberSchema })),
});
const journalSchema = z.object({ entries: z.array(entrySchema) });

export type JournalEntry = z.infer<typeof entrySchema>;
export type JournalLine = JournalEntry['lines'][number];

/** The newest first. */
export function askJournal(request: typeof fetch): Promise<ServerAnswer<{ entries: JournalEntry[] }>> {
  return askServer(request, '/api/audit-log', journalSchema);
}
