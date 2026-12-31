/** What yesterday was like: the first page of the day has the shortest address. */
export const MORNING_ADDRESS = '/';
/** The id of a venue follows, and then a day or the plan. */
export const VENUES_ADDRESS = '/venues';
const PLAN = 'plan';
/** What the counts have found missing. */
export const SHORTAGES_ADDRESS = '/shortages';
/** Goods that have become dearer. */
export const PRICE_RISES_ADDRESS = '/price-rises';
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
/** Cities, venues, brands, legal entities and warehouses. A form follows. */
export const STRUCTURE_ADDRESS = '/structure';

export const STRUCTURE_KINDS = ['city', 'brand', 'legal-entity', 'venue', 'warehouse'] as const;
export type StructureKind = (typeof STRUCTURE_KINDS)[number];
const NEW = 'new';

/** The form that adds one. */
export function newPartAddress(kind: StructureKind): string {
  return `${STRUCTURE_ADDRESS}/${NEW}/${kind}`;
}

/** The form that corrects it. */
export function partAddress(kind: StructureKind, id: string): string {
  return `${STRUCTURE_ADDRESS}/${kind}/${id}`;
}

export interface PartInAddress {
  readonly kind: StructureKind;
  /** Undefined for a new one. */
  readonly id: string | undefined;
}

/** Which form an address inside of `/structure` names. Whether there is such a thing is up to the server. */
export function partInAddress(path: string): PartInAddress | undefined {
  const [first = '', second = '', ...more] = path.startsWith(`${STRUCTURE_ADDRESS}/`) ? path.slice(STRUCTURE_ADDRESS.length + 1).split('/') : [];
  if (second === '' || more.length > 0) return undefined;
  const kind = STRUCTURE_KINDS.find((one) => one === (first === NEW ? second : first));
  return kind && { kind, id: first === NEW ? undefined : second };
}

/** The id of the shift follows. */
export function shiftAddress(shiftId: string): string {
  return `${SHIFTS_ADDRESS}/${shiftId}`;
}

/** One day of a venue, `YYYY-MM-DD`. */
export function venueDayAddress(venueId: string, day: string): string {
  return `${VENUES_ADDRESS}/${venueId}/${day}`;
}

/** The form of its food cost target. */
export function planAddress(venueId: string): string {
  return venueDayAddress(venueId, PLAN);
}

export interface VenueInAddress {
  readonly venueId: string;
  readonly day: string;
  readonly isPlan: boolean;
}

/** What an address inside of `/venues` names. Whether there is such a venue and such a day is up to the server. */
export function venueInAddress(path: string): VenueInAddress | undefined {
  const [venueId, day = '', ...more] = path.startsWith(`${VENUES_ADDRESS}/`) ? path.slice(VENUES_ADDRESS.length + 1).split('/') : [];
  return venueId === undefined || more.length > 0 ? undefined : { venueId, day, isPlan: day === PLAN };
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
