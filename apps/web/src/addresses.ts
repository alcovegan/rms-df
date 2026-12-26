/** Shows whether the parts of the system work together. */
export const SYSTEM_ADDRESS = '/system';
export const SHIFTS_ADDRESS = '/shifts';
export const STOCK_ADDRESS = '/stock';
export const RECEIPT_ADDRESS = '/stock/receipt';
export const OPENING_ADDRESS = '/stock/opening';
export const COOKING_ADDRESS = '/stock/cooking';
/** The form of a count. The id of a recorded one may follow. */
export const COUNT_ADDRESS = '/stock/count';
/** The id of the document follows. */
export const CORRECTION_ADDRESS = '/stock/correction';
export const PURCHASES_ADDRESS = '/purchases';
export const NEW_ORDER_ADDRESS = '/purchases/order';
export const AGREED_PRICE_ADDRESS = '/purchases/price';
export const RECIPES_ADDRESS = '/recipes';
export const NEW_RECIPE_ADDRESS = '/recipes/new';
export const JOURNAL_ADDRESS = '/journal';

/** The id of the shift follows. */
export function shiftAddress(shiftId: string): string {
  return `${SHIFTS_ADDRESS}/${shiftId}`;
}

/** Where an address leads, if it has no page of its own. The start address is kept free for the morning screen. */
export function redirectFrom(path: string): string | undefined {
  return path === '/' ? SYSTEM_ADDRESS : undefined;
}

/** What a count has found. */
export function countAddress(countId: string): string {
  return `${COUNT_ADDRESS}/${countId}`;
}

export function correctionAddress(documentId: string): string {
  return `${CORRECTION_ADDRESS}/${documentId}`;
}

const ORDER = 'order';

/** The receipt of this order. It works in a new tab as well. */
export function receiptAddress(orderId: string): string {
  return `${RECEIPT_ADDRESS}?${new URLSearchParams({ [ORDER]: orderId }).toString()}`;
}

/** The order that the part of the address after the question mark names. Empty if it names none. */
export function orderInAddress(search: string): string {
  return new URLSearchParams(search).get(ORDER) ?? '';
}
