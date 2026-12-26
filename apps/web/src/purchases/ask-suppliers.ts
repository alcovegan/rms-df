import { z } from 'zod';

import { askServer, type ServerAnswer } from '../lib/ask-server.ts';
import { exactNumberSchema } from '../lib/exact-number.ts';
import type { Memory } from '../lib/use-question.ts';
import { unitSchema } from '../stock/units.ts';

const agreedPriceSchema = z.object({
  id: z.string(),
  stockItemId: z.string(),
  name: z.string(),
  unit: unitSchema,
  price: exactNumberSchema,
  /** Days in the venue, `YYYY-MM-DD`. Both belong to the term. */
  validFrom: z.iso.date(),
  /** Null: without an end. */
  validTo: z.iso.date().nullable(),
});
const suppliersSchema = z.object({
  /** In the venue, by the clock of the database. */
  today: z.iso.date(),
  /** By name. Their prices are in force today or begin later, by the name of the item and the first day. */
  suppliers: z.array(z.object({ id: z.string(), name: z.string(), prices: z.array(agreedPriceSchema) })),
});

export type AgreedPrice = z.infer<typeof agreedPriceSchema>;
export type SuppliersReport = z.infer<typeof suppliersSchema>;
export type Supplier = SuppliersReport['suppliers'][number];

/** All pages of the purchases use the same answer. */
export const suppliersMemory: Memory<SuppliersReport> = { data: undefined };

export function askSuppliers(request: typeof fetch): Promise<ServerAnswer<SuppliersReport>> {
  return askServer(request, '/api/suppliers', suppliersSchema);
}

/** What can be ordered from the supplier today. The server has left out everything that is over or replaced. */
export function findPricesInForce({ today, suppliers }: SuppliersReport, supplierId: string): AgreedPrice[] {
  return suppliers.find(({ id }) => id === supplierId)?.prices.filter(({ validFrom }) => validFrom <= today) ?? [];
}
