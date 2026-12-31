import { z } from 'zod';

import { askServer, type ServerAnswer } from '../lib/ask-server.ts';
import type { Memory } from '../lib/use-question.ts';

const namedSchema = z.object({ id: z.string(), name: z.string() });
/** Every list by name. */
const structureSchema = z.object({
  cities: z.array(namedSchema),
  /** Null for a brand on its own and for an umbrella brand. */
  brands: z.array(namedSchema.extend({ umbrellaBrandId: z.string().nullable() })),
  legalEntities: z.array(namedSchema),
  venues: z.array(namedSchema.extend({ cityId: z.string(), address: z.string(), brandIds: z.array(z.string()) })),
  /** Without a venue for a warehouse of the whole group. */
  warehouses: z.array(namedSchema.extend({ venueId: z.string().nullable(), legalEntityId: z.string() })),
});
export type Structure = z.infer<typeof structureSchema>;

/** The page of the structure and all of its forms use the same answer. */
export const structureMemory: Memory<Structure> = { data: undefined };

export function askStructure(request: typeof fetch): Promise<ServerAnswer<Structure>> {
  return askServer(request, '/api/structure', structureSchema);
}

export function nameOf(rows: readonly { readonly id: string; readonly name: string }[], id: string | null | undefined): string | undefined {
  return rows.find((row) => row.id === id)?.name;
}
