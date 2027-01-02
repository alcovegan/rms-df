import { z } from 'zod';

import { askServer, type ServerAnswer } from '../lib/ask-server.ts';
import { exactNumberSchema } from '../lib/exact-number.ts';
import { PAUSE_MS } from '../lib/use-question.ts';
import { unitSchema } from '../stock/units.ts';

const itemSchema = z.object({ stockItemId: z.string(), name: z.string(), unit: unitSchema });
const namedSchema = z.object({ id: z.string(), name: z.string() });
const paidSchema = z.object({ price: exactNumberSchema, quantity: exactNumberSchema });
const receiptSchema = z.object({ documentId: z.string(), happenedAt: z.iso.datetime(), userName: z.string() });

/** An order together with what has come for it. The server alone compares them, the page only finds the words. */
export const orderSchema = z.object({
  id: z.string(),
  at: z.iso.datetime(),
  userName: z.string(),
  supplier: namedSchema,
  /** `venueId`: null for one of the whole group. An older server does not tell it. */
  warehouse: namedSchema.extend({ venueId: z.string().nullable().optional() }),
  /** Received: something has come, maybe not everything. */
  state: z.enum(['waiting', 'received']),
  lines: z.array(
    itemSchema.extend({
      quantity: exactNumberSchema,
      agreedPrice: exactNumberSchema,
      received: exactNumberSchema,
      /** Null while nothing has come for the order. Below zero: less than ordered. */
      quantityDifference: exactNumberSchema.nullable(),
      /** Every price at which it came. Above zero: dearer than agreed. */
      prices: z.array(paidSchema.extend({ priceDifference: exactNumberSchema })),
      overpaid: exactNumberSchema.nullable(),
    }),
  ),
  notOrdered: z.array(itemSchema.extend({ received: exactNumberSchema, prices: z.array(paidSchema) })),
  overpaid: exactNumberSchema.nullable(),
  receipts: z.array(receiptSchema),
});
const ordersSchema = z.object({ orders: z.array(orderSchema) });
const offAgreementSchema = z.object({
  receipts: z.array(receiptSchema.extend({ warehouseName: z.string(), lines: z.array(paidSchema.extend({ name: z.string(), unit: unitSchema })) })),
});

export type Order = z.infer<typeof orderSchema>;
export type OrderLine = Order['lines'][number];
export type NotOrderedItem = Order['notOrdered'][number];
/** The newest order first. */
export type OrdersReport = z.infer<typeof ordersSchema>;
export type OffAgreementReport = z.infer<typeof offAgreementSchema>;
export type OffAgreementReceipt = OffAgreementReport['receipts'][number];

/** So many orders are a hundred kilobytes, and so many are a megabyte. */
const MANY_ORDERS = 50;
const VERY_MANY_ORDERS = 500;
const PAUSE_OF_MANY_MS = 6_000;
const PAUSE_OF_VERY_MANY_MS = 30_000;

/** All orders that wait come every time, and in a large group that is a lot for the mobile internet. */
export function pauseOfOrders({ orders }: OrdersReport): number {
  if (orders.length <= MANY_ORDERS) return PAUSE_MS;
  return orders.length <= VERY_MANY_ORDERS ? PAUSE_OF_MANY_MS : PAUSE_OF_VERY_MANY_MS;
}

export function askOrders(request: typeof fetch): Promise<ServerAnswer<OrdersReport>> {
  return askServer(request, '/api/purchase-orders', ordersSchema);
}

export function askOffAgreement(request: typeof fetch): Promise<ServerAnswer<OffAgreementReport>> {
  return askServer(request, '/api/off-agreement-receipts', offAgreementSchema);
}

/** The orders of the list, and the given one also if it has left the list since: a form may have waited with it for long. */
export async function askOrdersWith(request: typeof fetch, orderId: string): Promise<ServerAnswer<OrdersReport>> {
  const answer = await askOrders(request);
  if (answer.state !== 'answered' || orderId === '' || answer.data.orders.some(({ id }) => id === orderId)) return answer;
  const one = await askOrder(request, orderId);
  if (one.state !== 'answered') return one;
  const { order } = one.data;
  return { state: 'answered', data: { orders: order ? [...answer.data.orders, order] : answer.data.orders } };
}

/** `order` is undefined if there is no such one. */
export async function askOrder(request: typeof fetch, orderId: string): Promise<ServerAnswer<{ readonly order: Order | undefined }>> {
  const answer = await askServer<Order | null>(request, `/api/purchase-orders/${encodeURIComponent(orderId)}`, orderSchema.nullable(), { whenNotFound: null });
  return answer.state === 'answered' ? { state: 'answered', data: { order: answer.data ?? undefined } } : answer;
}
