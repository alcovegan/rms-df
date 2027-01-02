import { ACCESS_LEVELS, reaches } from '@rms/domain';
import { z } from 'zod';

import { askServer, type ServerAnswer } from '../lib/ask-server.ts';
import { exactNumberSchema } from '../lib/exact-number.ts';
import { unitSchema } from './units.ts';
import { SEEING_STOCK, type WarehouseUse } from './warehouse-uses.ts';

const levelSchema = z.enum(ACCESS_LEVELS);
const warehouseSchema = z.object({
  id: z.string(),
  name: z.string(),
  /** Empty for a warehouse of the whole group. */
  venueName: z.string().nullable(),
  venueId: z.string().nullish(),
  /** What the person may do with it. A server from before there could be several roles does not tell it. */
  levels: z.object({ stock: levelSchema, goods_receipts: levelSchema, purchase_orders: levelSchema }).optional(),
});
const warehousesSchema = z.object({ warehouses: z.array(warehouseSchema) });
/** The server always tells it. An item without it is ordinary goods. */
const kindSchema = z.enum(['goods', 'preparation']).optional();
const stockItemsSchema = z.object({ stockItems: z.array(z.object({ id: z.string(), name: z.string(), unit: unitSchema, kind: kindSchema })) });

export const stockRowSchema = z.object({
  stockItemId: z.string(),
  name: z.string(),
  unit: unitSchema,
  kind: kindSchema,
  quantity: exactNumberSchema,
  cost: exactNumberSchema,
  /** Rounded to kopecks, empty if there is nothing in stock. */
  averagePrice: exactNumberSchema.nullable(),
});
const stockSchema = z.object({ items: z.array(stockRowSchema) });
const clockSchema = z.object({ now: z.iso.datetime() });

export type Warehouse = z.infer<typeof warehouseSchema>;
export type StockItem = z.infer<typeof stockItemsSchema>['stockItems'][number];
export type StockRow = z.infer<typeof stockRowSchema>;

/** What a document has made of an item. */
export const recordedRowSchema = stockRowSchema.extend({
  /** After a receipt: when the item was counted last since the goods came. Not there if an old receipt is repeated. */
  countedAfter: z.iso.datetime().nullable().optional(),
});
export type RecordedRow = z.infer<typeof recordedRowSchema>;

export interface StockReport {
  /** All whose stock the person sees, to choose from. */
  readonly warehouses: readonly Warehouse[];
  /** The one that the items belong to. Undefined if there are no warehouses at all. */
  readonly warehouseId: string | undefined;
  readonly items: readonly StockRow[];
  /** Whether there is everything that a document needs. A group from an earlier version has no items. */
  readonly isGroupComplete: boolean;
}

/** Whether the person may do just this with the warehouse. If nobody has told it, the server alone decides, as before. */
export function mayUse({ levels }: Pick<Warehouse, 'levels'>, { section, level }: WarehouseUse): boolean {
  return !levels || reaches(levels[section], level);
}

/** The wanted warehouse. If that is gone, the one that is wanted otherwise, and then the first one. */
export function chooseWarehouse(warehouses: readonly Warehouse[], wantedId: string | undefined, otherwiseId?: string): Warehouse | undefined {
  return warehouses.find(({ id }) => id === wantedId) ?? warehouses.find(({ id }) => id === otherwiseId) ?? warehouses[0];
}

/** What there is in one warehouse. */
export function askItems(request: typeof fetch, warehouseId: string): Promise<ServerAnswer<{ items: StockRow[] }>> {
  return askServer(request, `/api/warehouses/${encodeURIComponent(warehouseId)}/stock`, stockSchema);
}

export async function askStock(request: typeof fetch, wantedId: string | undefined, otherwiseId?: string): Promise<ServerAnswer<StockReport>> {
  const answer = await askServer(request, '/api/warehouses', warehousesSchema);
  if (answer.state !== 'answered') return answer;
  const warehouses = answer.data.warehouses.filter((one) => mayUse(one, SEEING_STOCK));
  const warehouse = chooseWarehouse(warehouses, wantedId, otherwiseId);
  if (!warehouse) return { state: 'answered', data: { warehouses, warehouseId: undefined, items: [], isGroupComplete: false } };
  const stock = await askItems(request, warehouse.id);
  if (stock.state !== 'answered') return stock;
  const { items } = stock.data;
  const report = { warehouses, warehouseId: warehouse.id, items };
  // Where something has been recorded, there were items to record it with.
  if (items.length > 0) return { state: 'answered', data: { ...report, isGroupComplete: true } };
  const choices = await askChoices(request);
  if (choices.state !== 'answered') return choices;
  return { state: 'answered', data: { ...report, isGroupComplete: isComplete(choices.data) } };
}

/** Everything that a document can be put together from. */
export interface Choices {
  readonly warehouses: readonly Warehouse[];
  readonly stockItems: readonly StockItem[];
}

export async function askChoices(request: typeof fetch): Promise<ServerAnswer<Choices>> {
  const [warehouses, stockItems] = await Promise.all([
    askServer(request, '/api/warehouses', warehousesSchema),
    askServer(request, '/api/stock-items', stockItemsSchema),
  ]);
  if (warehouses.state !== 'answered') return warehouses;
  if (stockItems.state !== 'answered') return stockItems;
  return { state: 'answered', data: { ...warehouses.data, ...stockItems.data } };
}

/** Without either of the two nobody can fill in a document. */
export function isComplete({ warehouses, stockItems }: Choices): boolean {
  return warehouses.length > 0 && stockItems.length > 0;
}

export type ClockAnswer = ServerAnswer<z.infer<typeof clockSchema>>;

/** The time by which RMS records documents. The clock of a phone may be wrong by hours. */
export function askClock(request: typeof fetch): Promise<ClockAnswer> {
  return askServer(request, '/api/clock', clockSchema);
}
