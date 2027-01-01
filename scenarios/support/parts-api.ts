/**
 * Ticket 17: what `/api/morning`, `/api/shortages` and `/api/to-deal-with` say on top of the earlier tickets. The earlier
 * readers stay as they are, so the earlier scenarios get along without these fields. Here every one of them has to be there.
 */
import { type Mapping, mappingOf, parseObjects } from './json.js';
import { type ChartDay, type Figures, type Morning, percentOrNull, readDays, readFigures, readMorning } from './morning-api.js';
import type { StatusAnswer } from './status-api.js';
import { type Named, text } from './stock-api.js';

/** One city or one set of brands. */
export interface Part extends Figures {
  readonly id: string;
  readonly venueIds: readonly string[];
  readonly target: string | null;
  readonly days: readonly ChartDay[];
}
export interface CityPart extends Part {
  readonly name: string;
}
export interface BrandPart extends Part {
  /** Empty for the venues without a brand. */
  readonly brands: readonly Named[];
}
export interface PartsMorning extends Morning {
  readonly cities: readonly CityPart[];
  readonly brands: readonly BrandPart[];
  /** By the id of the venue. */
  readonly cityIds: ReadonlyMap<string, string>;
}

export const WITHOUT_BRAND = 'none';

/** The id of a set: the ids of its brands, lower case, sorted. */
export function setId(...brandIds: readonly string[]): string {
  return brandIds.map((id) => id.toLowerCase()).toSorted().join('+') || WITHOUT_BRAND;
}

function objects(source: Mapping, name: string): Mapping[] {
  if (!Array.isArray(source[name])) throw new Error(`Expected a list "${name}" in ${JSON.stringify(source).slice(0, 600)}`);
  return parseObjects(JSON.stringify(source[name]));
}

function textOrNull(source: Mapping, name: string): string | null {
  if (!(name in source)) throw new Error(`Expected "${name}" in ${JSON.stringify(source).slice(0, 600)}`);
  return source[name] === null ? null : text(source, name);
}

function readPart(source: Mapping): Part {
  const venueIds = source['venueIds'];
  if (!Array.isArray(venueIds)) throw new Error(`A part names its venues: ${JSON.stringify(source).slice(0, 600)}`);
  return { ...readFigures(source), id: text(source, 'id'), venueIds: venueIds.map(String), target: percentOrNull(source, 'target'), days: readDays(source) };
}

function bodyOf(answer: StatusAnswer): Mapping {
  if (answer.status !== 200) throw new Error(`Expected 200, got ${answer.status}: ${JSON.stringify(answer.body)}`);
  return mappingOf(answer.body);
}

/** One answer, so every figure in it is of one moment. */
export function readPartsMorning(answer: StatusAnswer): PartsMorning {
  const source = bodyOf(answer);
  return {
    ...readMorning(source),
    cities: objects(source, 'cities').map((city) => ({ ...readPart(city), name: text(city, 'name') })),
    brands: objects(source, 'brands').map((part) => ({ ...readPart(part), brands: objects(part, 'brands').map((brand) => ({ id: text(brand, 'id'), name: text(brand, 'name') })) })),
    cityIds: new Map(objects(source, 'venues').map((venue) => [text(venue, 'id'), text(venue, 'cityId')])),
  };
}

export function partOf<P extends Part>(parts: readonly P[], id: string): P {
  const found = parts.filter((part) => part.id === id);
  const [first] = found;
  if (!first || found.length > 1) throw new Error(`Expected one part "${id}", there are ${found.length} among ${parts.map((part) => part.id).join(', ')}`);
  return first;
}

export interface Place {
  readonly warehouseId: string;
  readonly venueId: string | null;
  readonly cityName: string | null;
}
export interface LastCount {
  readonly venueId: string | null;
  readonly at: string;
}

function readPlace(source: Mapping): Place {
  return { warehouseId: text(source, 'warehouseId'), venueId: textOrNull(source, 'venueId'), cityName: textOrNull(source, 'cityName') };
}

export function readShortagePlaces(answer: StatusAnswer): { readonly warehouses: readonly Place[]; readonly lastCounts: readonly LastCount[] } {
  const source = bodyOf(answer);
  return {
    warehouses: objects(source, 'warehouses').map(readPlace),
    lastCounts: objects(source, 'lastCounts').map((one) => ({ venueId: textOrNull(one, 'venueId'), at: new Date(text(one, 'at')).toISOString() })),
  };
}

export function readToDealWithPlaces(answer: StatusAnswer): {
  readonly priceRises: readonly Place[];
  readonly belowZero: readonly Place[];
  readonly unknownDishes: readonly { readonly venueId: string | null; readonly cityName: string | null; readonly dishCodes: readonly string[] }[];
} {
  const source = bodyOf(answer);
  return {
    priceRises: objects(source, 'priceRises').map(readPlace),
    belowZero: objects(source, 'belowZero').map(readPlace),
    unknownDishes: objects(source, 'unknownDishes').map((one) => ({ venueId: textOrNull(one, 'venueId'), cityName: textOrNull(one, 'cityName'), dishCodes: objects(one, 'dishes').map((dish) => text(dish, 'dishCode')) })),
  };
}
