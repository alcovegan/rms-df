import type { ServerAnswer } from '../lib/ask-server.ts';
import { askItems, type StockRow } from '../stock/ask-stock.ts';

/** What there is to cook of. */
export interface WarehouseReport {
  /** Empty while no warehouse is chosen. */
  readonly warehouseId: string;
  readonly items: readonly StockRow[];
}

export async function askWarehouse(request: typeof fetch, warehouseId: string): Promise<ServerAnswer<WarehouseReport>> {
  if (warehouseId === '') return { state: 'answered', data: { warehouseId, items: [] } };
  const stock = await askItems(request, warehouseId);
  return stock.state === 'answered' ? { state: 'answered', data: { warehouseId, items: stock.data.items } } : stock;
}
