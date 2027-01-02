import { z } from 'zod';

import { askServer, type ServerAnswer } from '../lib/ask-server.ts';
import { exactNumberSchema } from '../lib/exact-number.ts';
import { unitSchema } from '../stock/units.ts';

const aboutSchema = z.object({
  id: z.string(),
  /** The one in force. */
  version: z.int(),
  warehouseName: z.string(),
  /** Null for a warehouse of the whole group. An older server does not tell it. */
  venueId: z.string().nullable().optional(),
  happenedAt: z.iso.datetime(),
  /** Who recorded it. */
  userName: z.string(),
});
const lineSchema = z.object({ lineNumber: z.int(), name: z.string(), unit: unitSchema, quantity: exactNumberSchema });

const documentSchema = z.discriminatedUnion('kind', [
  aboutSchema.extend({ kind: z.enum(['goods_receipt', 'stocktake']), lines: z.array(lineSchema.extend({ price: exactNumberSchema })) }),
  /** Nobody has written a price into them. */
  aboutSchema.extend({ kind: z.literal('cooking') }),
  aboutSchema.extend({ kind: z.literal('stock_count') }),
]);

export type AnyDocument = z.infer<typeof documentSchema>;
export type PricedDocument = Extract<AnyDocument, { readonly lines: unknown }>;
export type PricedLine = PricedDocument['lines'][number];

/** Null if there is no such document. */
export function askDocument(request: typeof fetch, id: string): Promise<ServerAnswer<AnyDocument | null>> {
  return askServer(request, `/api/documents/${encodeURIComponent(id)}`, documentSchema.nullable(), { whenNotFound: null });
}
