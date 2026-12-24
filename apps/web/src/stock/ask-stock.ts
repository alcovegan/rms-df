import { z } from 'zod';

import { askServer, type ServerAnswer } from '../lib/ask-server.ts';
import { exactNumberSchema } from '../lib/exact-number.ts';
import { unitSchema } from './units.ts';

const warehouseSchema = z.object({
  id: z.string(),
  name: z.string(),
  /** Empty for a warehouse of the whole group. */
  venueName: z.string().nullable(),
});
const warehousesSchema = z.object({ warehouses: z.array(warehouseSchema) });
const usersSchema = z.object({ users: z.array(z.object({ id: z.string(), name: z.string(), position: z.string() })) });
const stockItemsSchema = z.object({ stockItems: z.array(z.object({ id: z.string(), name: z.string(), unit: unitSchema })) });

export const stockRowSchema = z.object({
  stockItemId: z.string(),
  name: z.string(),
  unit: unitSchema,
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

export interface StockReport {
  /** All of them, to choose from. */
  readonly warehouses: readonly Warehouse[];
  /** The one that the items belong to. Undefined if there are no warehouses at all. */
  readonly warehouseId: string | undefined;
  readonly items: readonly StockRow[];
  /** Whether there is everything that a document needs. A group from an earlier version has neither people nor items. */
  readonly isGroupComplete: boolean;
}

/** The wanted warehouse, or the first one if that is gone. */
export function chooseWarehouse(warehouses: readonly Warehouse[], wantedId: string | undefined): Warehouse | undefined {
  return warehouses.find(({ id }) => id === wantedId) ?? warehouses[0];
}

export async function askStock(request: typeof fetch, wantedId: string | undefined): Promise<ServerAnswer<StockReport>> {
  const answer = await askServer(request, '/api/warehouses', warehousesSchema);
  if (answer.state !== 'answered') return answer;
  const { warehouses } = answer.data;
  const warehouse = chooseWarehouse(warehouses, wantedId);
  if (!warehouse) return { state: 'answered', data: { warehouses, warehouseId: undefined, items: [], isGroupComplete: false } };
  const stock = await askServer(request, `/api/warehouses/${encodeURIComponent(warehouse.id)}/stock`, stockSchema);
  if (stock.state !== 'answered') return stock;
  const { items } = stock.data;
  const report = { warehouses, warehouseId: warehouse.id, items };
  // Where something has been recorded, there were people and items to record it with.
  if (items.length > 0) return { state: 'answered', data: { ...report, isGroupComplete: true } };
  const choices = await askChoices(request);
  if (choices.state !== 'answered') return choices;
  return { state: 'answered', data: { ...report, isGroupComplete: isComplete(choices.data) } };
}

/** Everything that a document can be put together from. */
export interface Choices {
  readonly users: z.infer<typeof usersSchema>['users'];
  readonly warehouses: readonly Warehouse[];
  readonly stockItems: readonly StockItem[];
}

export async function askChoices(request: typeof fetch): Promise<ServerAnswer<Choices>> {
  const [users, warehouses, stockItems] = await Promise.all([
    askServer(request, '/api/users', usersSchema),
    askServer(request, '/api/warehouses', warehousesSchema),
    askServer(request, '/api/stock-items', stockItemsSchema),
  ]);
  if (users.state !== 'answered') return users;
  if (warehouses.state !== 'answered') return warehouses;
  if (stockItems.state !== 'answered') return stockItems;
  return { state: 'answered', data: { ...users.data, ...warehouses.data, ...stockItems.data } };
}

/** Without any one of the three nobody can fill in a document. */
export function isComplete({ users, warehouses, stockItems }: Choices): boolean {
  return users.length > 0 && warehouses.length > 0 && stockItems.length > 0;
}

/** Milliseconds to add to the clock of this device to get the one of the database. Undefined if nobody has answered. */
export async function askClockDifference(request: typeof fetch, now: () => number): Promise<number | undefined> {
  const askedAt = now();
  const answer = await askServer(request, '/api/clock', clockSchema);
  if (answer.state !== 'answered') return undefined;
  // The time was taken somewhere between the question and the answer.
  return Date.parse(answer.data.now) - (askedAt + now()) / 2;
}
