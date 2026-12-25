import { formatMoment, formatTime, localDayOf } from '../lib/format.ts';
import { formatQuantity } from '../stock/format.ts';
import type { Order } from './ask-orders.ts';
import { findLacking } from './differences.ts';

/** More would not fit into a line of a list. */
const NAMED_ITEMS = 2;

function describeMoment(iso: string, now: Date): string {
  return localDayOf(iso) === localDayOf(now.toISOString()) ? `сегодня, ${formatTime(iso)}` : formatMoment(iso, now);
}

/**
 * «Ферма, 24 декабря, 12:15: Куриное филе 10 кг, Яйцо 30 шт и ещё 1»: two orders from one supplier are told apart by the
 * moment and by what is in them.
 */
export function describeOrder({ supplier, at, lines }: Order, now: Date): string {
  const lacking = findLacking(lines);
  const named = lacking.slice(0, NAMED_ITEMS).map(({ name, quantity, unit }) => `${name} ${formatQuantity(quantity, unit)}`);
  const others = lacking.length - named.length;
  return `${supplier.name}, ${describeMoment(at, now)}: ${named.join(', ')}${others > 0 ? ` и ещё ${others}` : ''}`;
}

/** What can be received into the warehouse: every order that waits for it, and the chosen one also if a part has come. */
export function findOfferedOrders(orders: readonly Order[], warehouseId: string, chosenId: string): Order[] {
  return orders.filter(({ id, warehouse, state }) => id === chosenId || (warehouse.id === warehouseId && state === 'waiting'));
}
