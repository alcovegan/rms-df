import { decodeId } from './lib/decode-id.ts';

/** What yesterday was like: the first page of the day has the shortest address. */
export const MORNING_ADDRESS = '/';
/** The id of a venue follows, and then a day or the plan. */
export const VENUES_ADDRESS = '/venues';
const PLAN = 'plan';
/** What the counts have found missing. */
export const SHORTAGES_ADDRESS = '/shortages';
/** Goods that have become dearer. */
export const PRICE_RISES_ADDRESS = '/price-rises';
/** The id of a city follows, and then maybe one of its lists. */
export const CITIES_ADDRESS = '/cities';
/** The same of a set of brands. */
export const BRANDS_ADDRESS = '/brands';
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

/** TEMPORARY, ticket 18, step C: then every address shows «Вход» to whoever is not signed in. */
export const SIGN_IN_ADDRESS = '/sign-in';
/** The token follows after a `#`: that part never leaves the browser, so it gets into no log. */
export const INVITE_ADDRESS = '/invite';
/** The person who is signed in. */
export const ME_ADDRESS = '/me';
/** Everybody who works here. `new` or the id of a person may follow. */
export const EMPLOYEES_ADDRESS = '/employees';
const LINK = 'link';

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

export const NEW_EMPLOYEE_ADDRESS = `${EMPLOYEES_ADDRESS}/${NEW}`;

/** The form that corrects a person. */
export function employeeAddress(id: string): string {
  return `${EMPLOYEES_ADDRESS}/${id}`;
}

/** The link that was just given to them. */
export function employeeLinkAddress(id: string): string {
  return `${employeeAddress(id)}/${LINK}`;
}

export interface EmployeeInAddress {
  /** Undefined for a new one. */
  readonly id: string | undefined;
  readonly isLink: boolean;
}

/** Whom an address inside of `/employees` names. Whether there is such a person is up to the server. */
export function employeeInAddress(path: string): EmployeeInAddress | undefined {
  const [id = '', link, ...more] = path.startsWith(`${EMPLOYEES_ADDRESS}/`) ? path.slice(EMPLOYEES_ADDRESS.length + 1).split('/') : [];
  if (id === '' || more.length > 0 || (link !== undefined && (link !== LINK || id === NEW))) return undefined;
  return { id: id === NEW ? undefined : id, isLink: link !== undefined };
}

/** What a person opens to choose a password. */
export function invitationLink(origin: string, token: string): string {
  return `${origin}${INVITE_ADDRESS}#${token}`;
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

/** What the venues of the group can be divided by: cities, or sets of brands. */
export const GROUPINGS = ['city', 'brand'] as const;
export type Grouping = (typeof GROUPINGS)[number];
const ADDRESS_OF_GROUPING: Readonly<Record<Grouping, string>> = { city: CITIES_ADDRESS, brand: BRANDS_ADDRESS };

/** A city or a set of brands. */
export interface NamedPart {
  readonly grouping: Grouping;
  readonly id: string;
}

/** What can be looked at of a part alone. */
const PAGES_OF_PART = ['morning', 'shortages', 'price-rises'] as const;
export type PageOfPart = (typeof PAGES_OF_PART)[number];
/** Behind the id. The lists are called as those of the whole group. */
const ENDINGS: Readonly<Record<PageOfPart, string>> = { morning: '', shortages: SHORTAGES_ADDRESS, 'price-rises': PRICE_RISES_ADDRESS };

/** The id stays as it is: a `+` between the ids of brands means itself there. */
export function pageOfPartAddress({ grouping, id }: NamedPart, page: PageOfPart = 'morning'): string {
  return `${ADDRESS_OF_GROUPING[grouping]}/${id}${ENDINGS[page]}`;
}

export interface PartPageInAddress extends NamedPart {
  readonly page: PageOfPart;
}

/** Which part of the group an address names. Whether there is such a part is up to the server. */
export function partPageInAddress(path: string): PartPageInAddress | undefined {
  const grouping = GROUPINGS.find((one) => path.startsWith(`${ADDRESS_OF_GROUPING[one]}/`));
  if (!grouping) return undefined;
  const [id = '', list = '', ...more] = path.slice(ADDRESS_OF_GROUPING[grouping].length + 1).split('/');
  const page = PAGES_OF_PART.find((one) => ENDINGS[one] === (list === '' ? '' : `/${list}`));
  return id === '' || more.length > 0 || !page ? undefined : { grouping, id: decodeId(id).toLowerCase(), page };
}

/** What a count has found. */
export function countAddress(countId: string): string {
  return `${COUNT_ADDRESS}/${countId}`;
}

export function correctionAddress(documentId: string): string {
  return `${CORRECTION_ADDRESS}/${documentId}`;
}

const WAREHOUSE = 'warehouse';

/** What there is in this warehouse. It works in a new tab as well. */
export function stockAddress(warehouseId: string): string {
  return `${STOCK_ADDRESS}?${new URLSearchParams({ [WAREHOUSE]: warehouseId }).toString()}`;
}

/** The warehouse that the part of the address after the question mark names. Undefined if it names none. */
export function warehouseInAddress(search: string): string | undefined {
  return new URLSearchParams(search).get(WAREHOUSE) || undefined;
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
