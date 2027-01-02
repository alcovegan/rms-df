import type { Need } from '../session/person-context.ts';

/** What one does with a warehouse: a section and the level that it takes. */
export interface WarehouseUse extends Need {
  /** For these `/api/warehouses` tells the level of the person at every warehouse. */
  readonly section: 'stock' | 'goods_receipts' | 'purchase_orders';
}

/** As the server asks for it at the addresses of the forms. */
export const RECEIVING: WarehouseUse = { section: 'goods_receipts', level: 'decides' };
/** A count, a cooking and an opening balance. */
export const KEEPING: WarehouseUse = { section: 'stock', level: 'decides' };
export const ORDERING: WarehouseUse = { section: 'purchase_orders', level: 'decides_within' };
export const SEEING_ORDERS: WarehouseUse = { section: 'purchase_orders', level: 'sees' };
export const SEEING_STOCK: WarehouseUse = { section: 'stock', level: 'sees' };
