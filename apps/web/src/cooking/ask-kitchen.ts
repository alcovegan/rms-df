import type { ServerAnswer } from '../lib/ask-server.ts';
import { askPreparations, type PreparationsReport, preparationsMemory } from '../recipes/ask-preparations.ts';
import { askItems, type StockRow } from '../stock/ask-stock.ts';

/** What the kitchen can make, and what there is to make it of. */
export interface KitchenReport {
  readonly preparations: PreparationsReport;
  /** Empty while no warehouse is chosen. */
  readonly warehouseId: string;
  readonly items: readonly StockRow[];
}

export async function askKitchen(request: typeof fetch, warehouseId: string): Promise<ServerAnswer<KitchenReport>> {
  const [preparations, stock] = await Promise.all([
    askPreparations(request),
    warehouseId === '' ? undefined : askItems(request, warehouseId),
  ]);
  if (preparations.state !== 'answered') return preparations;
  // The list of recipes may show it at once.
  preparationsMemory.data = preparations.data;
  if (stock && stock.state !== 'answered') return stock;
  return { state: 'answered', data: { preparations: preparations.data, warehouseId, items: stock?.data.items ?? [] } };
}
