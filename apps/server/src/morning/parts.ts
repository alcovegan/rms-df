import type { Decimal } from '@rms/domain';

import { compareOverspends, describeChartDay, describeFigures, lookAtGroup, type LookedAt, overspendOfDay, type ShownChartDay, type ShownFigures } from './day-figures.ts';
import type { Brand } from './venues.ts';

/* Several venues seen as one: the whole group, those of a city, those of a set of brands. All of them are added up here. */

export interface ShownDays {
  readonly day: string;
  /** The same weekday a week before. One of `days`. */
  readonly comparedDay: string;
  /** Of the charts, the oldest first. The last one is `day`. */
  readonly days: readonly string[];
}

/** What a part is made of. */
export interface SeenVenue {
  readonly venue: { readonly id: string; readonly cityId: string; readonly city: string; readonly brands: readonly Brand[] };
  readonly ofDays: ReadonlyMap<string, LookedAt>;
}

export interface Together extends ShownFigures {
  readonly target: string | null;
  readonly days: ShownChartDay[];
}

interface Part extends Together {
  readonly id: string;
  /** In the order of the answer. */
  readonly venueIds: string[];
}
export interface CityPart extends Part {
  readonly name: string;
}
/** The venues in which exactly these brands work. So nobody's money is in two of them. */
export interface BrandsPart extends Part {
  /** By name. Empty: no brand works there. */
  readonly brands: Brand[];
}

function lookTogether(seen: readonly SeenVenue[], { day, comparedDay, days }: ShownDays): { readonly shown: Together; readonly overspend: Decimal | undefined } {
  const lookOn = (one: string): LookedAt => lookAtGroup(seen.flatMap(({ ofDays }) => ofDays.get(one) ?? []));
  const now = lookOn(day);
  return {
    shown: { ...describeFigures(now, lookOn(comparedDay)), target: now.target?.toString() ?? null, days: days.map((one) => describeChartDay(one, lookOn(one))) },
    overspend: overspendOfDay(now),
  };
}

export function describeTogether(seen: readonly SeenVenue[], shownDays: ShownDays): Together {
  return lookTogether(seen, shownDays).shown;
}

/** As PostgreSQL sorts names here. */
const names = new Intl.Collator('ru-RU');

/** The largest overspend first, then those without one by name. What has no name stands behind the names. */
function divide<Named extends { readonly id: string }>(
  seen: readonly SeenVenue[],
  shownDays: ShownDays,
  { partOf, nameOf }: { readonly partOf: (venue: SeenVenue['venue']) => Named; readonly nameOf: (part: Named) => string },
): (Named & Part)[] {
  return [...Map.groupBy(seen, ({ venue }) => partOf(venue).id).values()]
    .flatMap((own) => {
      const [first] = own;
      if (!first) return [];
      const part = partOf(first.venue);
      const { shown, overspend } = lookTogether(own, shownDays);
      return [{ name: nameOf(part), overspend, part: { ...part, venueIds: own.map(({ venue }) => venue.id), ...shown } }];
    })
    .toSorted((one, other) => Number(one.name === '') - Number(other.name === '') || names.compare(one.name, other.name))
    .toSorted(compareOverspends)
    .map(({ part }) => part);
}

export function describeCities(seen: readonly SeenVenue[], shownDays: ShownDays): CityPart[] {
  return divide(seen, shownDays, { partOf: ({ cityId, city }) => ({ id: cityId, name: city }), nameOf: ({ name }) => name });
}

const NO_BRAND = 'none';
const BETWEEN_IDS = '+';
const BETWEEN_NAMES = ' + ';

/** The same for the same brands, whatever their order is. It stands in an address. */
export function idOfBrands(brands: readonly Pick<Brand, 'id'>[]): string {
  const ids = brands.map(({ id }) => id.toLowerCase()).toSorted();
  return ids.length === 0 ? NO_BRAND : ids.join(BETWEEN_IDS);
}

export function describeBrands(seen: readonly SeenVenue[], shownDays: ShownDays): BrandsPart[] {
  return divide(seen, shownDays, {
    partOf: ({ brands }) => ({ id: idOfBrands(brands), brands: [...brands] }),
    nameOf: ({ brands }) => brands.map(({ name }) => name).join(BETWEEN_NAMES),
  });
}
