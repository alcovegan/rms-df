/** Ticket 17: warehouses of venues and of the whole group with something in them to be missing, dearer, below zero or unknown. */
import { query } from './database.js';
import { minutesTo, Venue } from './morning-system.js';
import { type Shop, Shop as NewShop, type Trade } from './sales-system.js';
import { Shelf } from './shortages-system.js';
import type { Named, StockItem } from './stock-api.js';
import { take } from './kitchen-api.js';
import { strangeDish } from './to-deal-with-system.js';

const OPENED_MINUTES_AGO = 30 * 24 * 60;
const COUNTED_MINUTES_AGO = 2;

/** Of no venue: a warehouse of the whole group with a till of its own. */
export function groupShop(trade: Trade): Shop {
  const shop = new NewShop(trade);
  query(trade.container, `update rms.warehouses set venue_id = null where id = '${shop.warehouse.id}'`);
  return shop;
}

export function rename(trade: Trade, warehouse: Named, name: string): void {
  query(trade.container, `update rms.warehouses set name = '${name}' where id = '${warehouse.id}'`);
}

export interface Missing {
  readonly shelf: Shelf;
  readonly item: StockItem;
  readonly at: string;
}

/** Ten at `price` were there, nine are counted: exactly `price` is missing. With `found` ten nothing is. */
export async function countOne(shop: Shop, price: string, found = '9'): Promise<Missing> {
  const shelf = new Shelf(shop);
  const item = await shop.goods();
  await shop.open([[item, '10', price]], OPENED_MINUTES_AGO);
  await shelf.count([[item, found]], COUNTED_MINUTES_AGO);
  return { shelf, item, at: shop.iso(COUNTED_MINUTES_AGO) };
}

/** One kilogram was there and three portions of a kilogram are sold: two are below zero. */
export async function sellBelowZero(shop: Shop, day: string): Promise<StockItem> {
  const item = await shop.goods();
  const dish = await shop.dish([take(item, '1')]);
  await shop.open([[item, '1', '100']], OPENED_MINUTES_AGO);
  await sellAt(shop, day, [shop.line(dish, '3')]);
  return item;
}

/** A dish of the till that RMS does not know. Returns its code and name. */
export async function sellStranger(shop: Shop, day: string, sum = '500'): Promise<{ readonly code: string; readonly name: string }> {
  const stranger = strangeDish();
  await sellAt(shop, day, [{ dishCode: stranger.code, dishName: stranger.name, quantity: '1', sum }]);
  return stranger;
}

async function sellAt(shop: Shop, day: string, lines: readonly Parameters<Shop['receipt']>[1][]): Promise<void> {
  const helper = new Venue(shop.trade, { existing: { id: '', name: 'никакое' } });
  await helper.sell(shop, ...shop.tillShifts, helper.dayShift(shop, day, [shop.receipt(minutesTo(shop, `${day}T13:00:00`), ...lines)]));
}
