import { z } from 'zod';

import { askServer, type ServerAnswer } from '../lib/ask-server.ts';
import { exactNumberSchema } from '../lib/exact-number.ts';
import { stockRowSchema } from '../stock/ask-stock.ts';
import { unitSchema } from '../stock/units.ts';

const sheetItemSchema = z.object({ stockItemId: z.string(), name: z.string(), unit: unitSchema });
/** An item to be counted. The server does not tell how much of it there is by the books. */
export type SheetItem = z.infer<typeof sheetItemSchema>;

const sheetSchema = z.object({ items: z.array(sheetItemSchema) });

export interface Sheet {
  readonly warehouseId: string;
  /** Null if there is no such warehouse any more. */
  readonly items: readonly SheetItem[] | null;
}

/** Everything that can be counted in the warehouse. Without one there is nothing to ask about. */
export async function askSheet(request: typeof fetch, warehouseId: string): Promise<ServerAnswer<Sheet>> {
  if (warehouseId === '') return { state: 'answered', data: { warehouseId, items: [] } };
  const answer = await askServer(request, `/api/warehouses/${encodeURIComponent(warehouseId)}/count-sheet`, sheetSchema.nullable(), { whenNotFound: null });
  return answer.state === 'answered' ? { state: 'answered', data: { warehouseId, items: answer.data?.items ?? null } } : answer;
}

export const differenceSchema = z.object({
  /** By the books, right before the count. */
  bookQuantity: exactNumberSchema,
  /** Below zero something is missing. */
  quantityDifference: exactNumberSchema,
  costDifference: exactNumberSchema,
});
export type Difference = z.infer<typeof differenceSchema>;

const lineSchema = sheetItemSchema.extend({
  kind: stockRowSchema.shape.kind,
  counted: exactNumberSchema,
  ...differenceSchema.shape,
  /** What the count had found when it was recorded. */
  atRecording: differenceSchema,
});
const countSchema = z.object({
  warehouseId: z.string(),
  /** Null for a warehouse of the whole group. An older server does not tell it. */
  venueId: z.string().nullable().optional(),
  warehouseName: z.string(),
  happenedAt: z.iso.datetime(),
  userName: z.string(),
  lines: z.array(lineSchema),
  shortageCost: exactNumberSchema,
  surplusCost: exactNumberSchema,
});
export type CountLine = z.infer<typeof lineSchema>;
export type ShownCount = z.infer<typeof countSchema>;

/** Null if there is no such count. */
export function askCount(request: typeof fetch, id: string): Promise<ServerAnswer<ShownCount | null>> {
  return askServer(request, `/api/stock-counts/${encodeURIComponent(id)}`, countSchema.nullable(), { whenNotFound: null });
}
