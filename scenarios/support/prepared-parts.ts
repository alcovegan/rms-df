/**
 * Ticket 17: answers of the server that are put together by the scenario, with cities and brands. The network of the example
 * on 25 December: 4 500 too much in Лесногорье, 800 in Верхний Яр, 300 less than planned in Новоозёрск. The figures of the
 * parts agree with those of their venues, as those of the server do.
 */
import type { ChartDay, Figures, Morning, MorningVenue } from './morning-api.js';
import { CHICKEN, chartOf, CHICKEN_ITEM, DAY, morningOf, NO_SHIFT, NOTHING_TO_DEAL_WITH, S5, venueWith } from './prepared-morning.js';
import type { Shortages, ShownShortage } from './shortages-api.js';
import type { ShownRise, ToDealWith } from './to-deal-with-api.js';

const id = (number: number) => `01990000-0000-7000-8000-0000000017${String(number).padStart(2, '0')}`;

export const FOREST = { id: id(1), name: 'Лесногорье' };
export const RIVER = { id: id(2), name: 'Верхний Яр' };
export const LAKE = { id: id(3), name: 'Новоозёрск' };
export const CANTEEN = { id: id(11), name: 'Самовар' };
export const PIES = { id: id(12), name: 'Пироги и точка' };
export const COFFEE = { id: id(13), name: 'Кофе у окна' };

export type City = typeof FOREST;
export interface VenueSpec {
  readonly name: string;
  readonly city: City;
  readonly brands: readonly City[];
  readonly figures: Figures;
  readonly hasTill?: boolean;
  readonly target?: string | null;
}

export type PreparedVenue = MorningVenue & { readonly cityId: string; readonly brandIds: readonly string[] };

export function preparedVenue({ name, city, brands, figures, hasTill = true, target = '13' }: VenueSpec, number: number): PreparedVenue {
  const inOrder = brands.toSorted((one, other) => one.name.localeCompare(other.name, 'ru'));
  const venue = venueWith(figures, { id: id(20 + number), name, city: city.name, brandNames: inOrder.map((brand) => brand.name), hasTill, target });
  return { ...venue, cityId: city.id, brandIds: inOrder.map((brand) => brand.id) };
}

interface PartFigures extends Figures {
  readonly venueIds: readonly string[];
  readonly target: string | null;
  readonly days: readonly ChartDay[];
}
export type PreparedCity = PartFigures & City;
export type PreparedBrands = PartFigures & { readonly id: string; readonly brands: readonly City[] };

function part(figures: Figures, venues: readonly PreparedVenue[], target: string | null = '13'): PartFigures {
  return { ...figures, venueIds: venues.map((venue) => venue.id), target, days: chartOf(figures, target) };
}

export function cityPart(city: City, venues: readonly PreparedVenue[], figures: Figures, target?: string | null): PreparedCity {
  return { ...city, ...part(figures, venues.filter((venue) => venue.cityId === city.id), target) };
}

export function brandPart(brands: readonly City[], venues: readonly PreparedVenue[], figures: Figures, target?: string | null): PreparedBrands {
  const inOrder = brands.toSorted((one, other) => one.name.localeCompare(other.name, 'ru'));
  const own = inOrder.map((brand) => brand.id).toSorted().join('+');
  return { id: own || 'none', brands: inOrder, ...part(figures, venues.filter((venue) => venue.brandIds.toSorted().join('+') === own), target) };
}

export type GroupedMorning = Morning & { readonly cities: readonly PreparedCity[]; readonly brands: readonly PreparedBrands[] };

export function groupedMorning(venues: readonly PreparedVenue[], group: Morning['group'], cities: readonly PreparedCity[], brands: readonly PreparedBrands[], changes: Partial<Morning> = {}): GroupedMorning {
  return { ...morningOf(venues, group, changes), cities, brands };
}

export function figures(revenue: string, overspend: string, changes: Partial<Figures> = {}): Figures {
  return { ...S5, revenue, overspend, foodCost: '14', ...changes };
}

export const VENUES: readonly PreparedVenue[] = [
  { name: 'Самовар на Вокзальной', city: FOREST, brands: [CANTEEN], figures: figures('5100', '2000') },
  { name: 'Самовар на Набережной', city: FOREST, brands: [PIES, CANTEEN], figures: figures('2600', '1500') },
  { name: 'Кофе у окна на Лесной', city: FOREST, brands: [COFFEE], figures: figures('1100', '800') },
  { name: 'Пироги на Рыночной', city: FOREST, brands: [PIES], figures: figures('1600', '200') },
  { name: 'Самовар на Заречной', city: RIVER, brands: [CANTEEN], figures: figures('1200', '800') },
  { name: 'Кофе у окна на Озёрной', city: LAKE, brands: [COFFEE], figures: figures('2700', '-300') },
].map(preparedVenue);

export const GROUP = { ...figures('14300', '5000'), target: '13' };
export const CITIES = [cityPart(FOREST, VENUES, figures('10400', '4500')), cityPart(RIVER, VENUES, figures('1200', '800')), cityPart(LAKE, VENUES, figures('2700', '-300'))];
export const BRANDS = [
  brandPart([CANTEEN], VENUES, figures('6300', '2800')),
  brandPart([PIES, CANTEEN], VENUES, figures('2600', '1500')),
  brandPart([COFFEE], VENUES, figures('3800', '500')),
  brandPart([PIES], VENUES, figures('1600', '200')),
];
export const NETWORK = groupedMorning(VENUES, GROUP, CITIES, BRANDS);
export const BOTH_SET = BRANDS[1]?.id ?? '';

const COUNTED = (day: string) => `${day}T09:20:00.000Z`;

function shortage(number: number, name: string, cost: string): ShownShortage {
  return { countId: id(40 + number), stockItemId: id(50 + number), name, unit: 'kg', kind: 'goods', quantity: '1', cost, countedAt: COUNTED(DAY), userName: 'Глеб Воронцов', since: { at: '2026-12-12T18:00:00.000Z', isFirst: false }, previousSurplus: null, nextSurplus: null, countsTogether: 1, reviewedBefore: null };
}

const at = (venue: PreparedVenue | undefined) => (venue === undefined ? { venueId: null, venueName: null, cityName: null } : { venueId: venue.id, venueName: venue.name, cityName: venue.city });

function warehouse(number: number, warehouseName: string, venue: PreparedVenue | undefined, item: ShownShortage) {
  return { warehouseId: id(60 + number), warehouseName, ...at(venue), cost: item.cost, items: [item] };
}

export const FOREST_ITEM = 'Мука пшеничная';
export const RIVER_ITEM = 'Масло сливочное';
export const COMMON_ITEM = 'Салфетки';
const [FIRST, , , , RIVER_VENUE] = VENUES;
/** 111 missing in a warehouse of Лесногорье, 700 in Верхний Яр, 900 in one of the whole group. The group has counted last. */
export const SHORTAGES = {
  cost: '1711',
  lastCountAt: COUNTED('2026-12-26'),
  warehouses: [
    warehouse(3, 'Распределительный', undefined, shortage(3, COMMON_ITEM, '900')),
    warehouse(2, 'Склад на Заречной', RIVER_VENUE, shortage(2, RIVER_ITEM, '700')),
    warehouse(1, 'Склад на Вокзальной', FIRST, shortage(1, FOREST_ITEM, '111')),
  ],
  lastCounts: [
    { venueId: FIRST?.id ?? '', at: COUNTED('2026-12-20') },
    { venueId: RIVER_VENUE?.id ?? '', at: COUNTED('2026-12-25') },
    { venueId: null, at: COUNTED('2026-12-26') },
  ],
} satisfies Shortages & { readonly lastCounts: readonly object[] };
export const NOTHING_MISSING = { ...SHORTAGES, cost: '0', warehouses: [] };

function rise(number: number, name: string, warehouseName: string, venue: PreparedVenue | undefined): ShownRise & { readonly venueId: string | null; readonly cityName: string | null } {
  return { warehouseId: id(70 + number), warehouseName, ...at(venue), stockItemId: id(80 + number), name, unit: 'kg', earlierPrice: '340', price: '386', percent: '13.5', extraCost: '1748', since: '2026-12-24T11:05:00.000Z', receipts: 1, lastReceiptId: id(90 + number), supplierName: null };
}

export const FOREST_RISE = CHICKEN;
export const COMMON_RISE = 'Сахар';
export const TO_DEAL_WITH = { ...NOTHING_TO_DEAL_WITH, priceRises: [rise(1, FOREST_RISE, 'Склад на Вокзальной', FIRST), rise(2, COMMON_RISE, 'Распределительный', undefined)] } satisfies ToDealWith;
export const RISE_ITEM = CHICKEN_ITEM.name;

/** Every address that the pages of a part ask answers something. */
export const FULL = { '/api/morning': NETWORK, '/api/shortages': SHORTAGES, '/api/to-deal-with': TO_DEAL_WITH };

export function nothingYesterday(changes: Partial<Figures> = {}): Figures {
  return { ...NO_SHIFT, ...changes };
}
