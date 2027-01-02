import type { GroupSection } from '@rms/domain';

import {
  AGREED_PRICE_ADDRESS,
  COOKING_ADDRESS,
  CORRECTION_ADDRESS,
  COUNT_ADDRESS,
  employeeInAddress,
  EMPLOYEES_ADDRESS,
  JOURNAL_ADDRESS,
  ME_ADDRESS,
  MORNING_ADDRESS,
  NEW_ORDER_ADDRESS,
  NEW_RECIPE_ADDRESS,
  OPENING_ADDRESS,
  partInAddress,
  partPageInAddress,
  PRICE_RISES_ADDRESS,
  PURCHASES_ADDRESS,
  RECEIPT_ADDRESS,
  RECIPES_ADDRESS,
  SHIFTS_ADDRESS,
  SHORTAGES_ADDRESS,
  STOCK_ADDRESS,
  STRUCTURE_ADDRESS,
  SYSTEM_ADDRESS,
  venueInAddress,
} from './addresses.ts';
import { decodeId } from './lib/decode-id.ts';
import { type Need, rightsOf, type Where } from './session/person-context.ts';
import type { Person } from './session/person.ts';

/** `any_role`: whatever it is. `owner`: what no role gives. Otherwise one of the needs is enough. */
type PageAccess =
  | 'everybody'
  | 'any_role'
  | 'owner'
  | {
      readonly oneOf: readonly Need[];
      /** Needed besides and at the same place: the page asks for something of another section too. */
      readonly also?: Need;
      /** It changes something that the whole group has in common, so a role for some venues is not enough. */
      readonly isCommon?: true;
    };

/** The places of the navigation, in their order. */
const MAIN_PLACES = ['morning', 'stock', 'recipes', 'journal', 'shifts', 'system'] as const;
type MainPlace = (typeof MAIN_PLACES)[number];

export interface PageFacts {
  /** Only of a page that has an address of its own. The others have an id in it, see `pageAt`. */
  readonly address?: string;
  /** Every address inside of this one that is not another page. */
  readonly inside?: string;
  /** Without it nobody knows whom the page is for, so a page that does not say it cannot be added. */
  readonly access: PageAccess;
  /** Which place of the navigation it belongs to. */
  readonly belongsTo?: MainPlace;
  /** What its form is called where the drafts lie, see `findUnsent`. Only if somebody types something there. */
  readonly draft?: string;
}

const sees = (...sections: readonly GroupSection[]): PageAccess => ({ oneOf: sections.map((section) => ({ section, level: 'sees' })) });
const seesBoth = (section: GroupSection, other: GroupSection): PageAccess => ({ oneOf: [{ section, level: 'sees' }], also: { section: other, level: 'sees' } });
const decides = (...sections: readonly GroupSection[]): PageAccess => ({ oneOf: sections.map((section) => ({ section, level: 'decides' })) });
const decidesForAll = (section: GroupSection): PageAccess => ({ oneOf: [{ section, level: 'decides' }], isCommon: true });

/**
 * All pages, and what each of them needs. This is the only place that decides it, like the access of the addresses of the
 * server: `App` opens a page only if `openingOf` says so, and a page that is not opened asks the server for nothing. And `AppLink`
 * shows no link to a page that would not open.
 */
const PAGES_BY_NAME = {
  morning: { address: MORNING_ADDRESS, access: sees('cost'), belongsTo: 'morning' },
  part_morning: { access: sees('cost'), belongsTo: 'morning' },
  venue_day: { access: sees('cost'), belongsTo: 'morning' },
  plan: { access: decides('group_structure'), belongsTo: 'morning', draft: 'food_cost_target' },
  shortages: { address: SHORTAGES_ADDRESS, access: sees('stock'), belongsTo: 'morning' },
  // Which venues a city or a brand has only the morning tells.
  part_shortages: { access: seesBoth('stock', 'cost'), belongsTo: 'morning' },
  price_rises: { address: PRICE_RISES_ADDRESS, access: seesBoth('goods_receipts', 'cost'), belongsTo: 'morning' },
  part_price_rises: { access: seesBoth('goods_receipts', 'cost'), belongsTo: 'morning' },
  structure: { address: STRUCTURE_ADDRESS, access: sees('group_structure'), belongsTo: 'morning' },
  structure_form: { access: decides('group_structure'), belongsTo: 'morning', draft: 'structure' },
  stock: { address: STOCK_ADDRESS, access: sees('stock'), belongsTo: 'stock' },
  receipt: { address: RECEIPT_ADDRESS, access: decides('goods_receipts'), belongsTo: 'stock', draft: 'goods_receipt' },
  opening: { address: OPENING_ADDRESS, access: decides('stock'), belongsTo: 'stock', draft: 'stocktake' },
  cooking: { address: COOKING_ADDRESS, access: decides('stock'), belongsTo: 'stock', draft: 'cooking' },
  count: { address: COUNT_ADDRESS, access: decides('stock'), belongsTo: 'stock', draft: 'stock_count' },
  count_result: { inside: COUNT_ADDRESS, access: sees('stock'), belongsTo: 'stock' },
  correction: { inside: CORRECTION_ADDRESS, access: decides('stock', 'goods_receipts'), belongsTo: 'stock', draft: 'correction' },
  purchases: { address: PURCHASES_ADDRESS, access: sees('purchase_orders', 'goods_receipts', 'suppliers'), belongsTo: 'stock' },
  order: { address: NEW_ORDER_ADDRESS, access: { oneOf: [{ section: 'purchase_orders', level: 'decides_within' }] }, belongsTo: 'stock', draft: 'purchase_order' },
  agreed_price: { address: AGREED_PRICE_ADDRESS, access: decidesForAll('suppliers'), belongsTo: 'stock', draft: 'agreed_price' },
  recipes: { address: RECIPES_ADDRESS, access: sees('menu', 'recipes'), belongsTo: 'recipes' },
  new_recipe: { address: NEW_RECIPE_ADDRESS, access: decidesForAll('recipes'), belongsTo: 'recipes', draft: 'recipe' },
  journal: { address: JOURNAL_ADDRESS, access: sees('stock'), belongsTo: 'journal' },
  shifts: { address: SHIFTS_ADDRESS, access: sees('sales_and_shifts'), belongsTo: 'shifts' },
  shift: { inside: SHIFTS_ADDRESS, access: sees('sales_and_shifts'), belongsTo: 'shifts' },
  me: { address: ME_ADDRESS, access: 'everybody' },
  employees: { address: EMPLOYEES_ADDRESS, access: sees('employees_and_roles') },
  employee: { access: 'owner', draft: 'person' },
  system: { address: SYSTEM_ADDRESS, access: 'any_role', belongsTo: 'system' },
} as const satisfies Readonly<Record<string, PageFacts>>;

export type PageName = keyof typeof PAGES_BY_NAME;
export const PAGES: Readonly<Record<PageName, PageFacts>> = PAGES_BY_NAME;
export const PAGE_NAMES = Object.keys(PAGES_BY_NAME) as PageName[];

/** An unknown address opens the state of the system. */
export function pageAt(path: string): PageName {
  const part = partPageInAddress(path);
  if (part) return ({ morning: 'part_morning', shortages: 'part_shortages', 'price-rises': 'part_price_rises' } as const)[part.page];
  const venue = venueInAddress(path);
  if (venue) return venue.isPlan ? 'plan' : 'venue_day';
  if (partInAddress(path)) return 'structure_form';
  if (employeeInAddress(path)) return 'employee';
  const isInside = ({ inside }: PageFacts) => inside !== undefined && path.startsWith(`${inside}/`);
  return PAGE_NAMES.find((name) => PAGES[name].address === path) ?? PAGE_NAMES.find((name) => isInside(PAGES[name])) ?? 'system';
}

/** `common`: the role would be enough, but it works only in some of the venues. */
export type Opening = 'open' | 'closed' | 'common';

/** `where`: only for a page about something of a certain venue. */
export function openingOf(person: Pick<Person, 'isOwner' | 'access'>, name: PageName, where?: Where): Opening {
  const needed = PAGES[name].access;
  if (needed === 'everybody') return 'open';
  if (!person.access) return 'closed';
  if (needed === 'any_role') return 'open';
  if (needed === 'owner') return person.isOwner ? 'open' : 'closed';
  const { mayAll } = rightsOf(person);
  const isEnough = (at: Where) => needed.oneOf.some((need) => mayAll(needed.also ? [need, needed.also] : [need], at));
  if (needed.isCommon) return isEnough(null) ? 'open' : isEnough(undefined) ? 'common' : 'closed';
  return isEnough(where) ? 'open' : 'closed';
}

/** What becomes of a link to this address. If it names a venue itself, that one decides, otherwise `where`. */
export function openingOfAddress(person: Pick<Person, 'isOwner' | 'access'>, address: string, where?: Where): Opening {
  const [path = ''] = address.split(/[?#]/);
  const venue = venueInAddress(path);
  return openingOf(person, pageAt(path), venue ? decodeId(venue.venueId) : where);
}

/** What the navigation has for somebody, in its order. */
export interface MainPage {
  readonly name: PageName;
  /** The pages that belong to it are marked with it. */
  readonly place: MainPlace;
}

/**
 * Only what is open. Whoever has no «Склад» finds «Закупки» in its place: there is no room for one more name at 360 px, and all
 * others get there from «Склад». The state of the system is a matter of owners, though its address opens for everybody.
 */
export function mainPagesOf(person: Pick<Person, 'isOwner' | 'access'>): MainPage[] {
  const isOpen = (name: PageName) => openingOf(person, name) === 'open';
  return MAIN_PLACES.flatMap((place): MainPage[] => {
    if (place === 'system') return person.isOwner ? [{ name: place, place }] : [];
    if (place === 'stock' && !isOpen('stock')) return isOpen('purchases') ? [{ name: 'purchases', place }] : [];
    return isOpen(place) ? [{ name: place, place }] : [];
  });
}

/** Where a person begins whose role does not open the morning. */
const FIRST_PAGES = ['morning', 'stock', 'purchases', 'recipes', 'shifts'] as const satisfies readonly PageName[];

/** Every role opens one of them. */
export function firstPageOf(person: Pick<Person, 'isOwner' | 'access'>): { readonly name: PageName; readonly address: string } {
  const name = FIRST_PAGES.find((one) => openingOf(person, one) === 'open') ?? 'me';
  return { name, address: PAGES_BY_NAME[name].address };
}
