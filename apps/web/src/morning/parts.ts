import { type Grouping, GROUPINGS, type NamedPart } from '../addresses.ts';
import type { ChartDay, Morning, MorningVenue } from './ask-morning.ts';
import { partTexts as texts } from './texts.ts';

/** A city or a set of brands with its figures of yesterday. */
export interface PartOfGroup extends NamedPart {
  readonly name: string;
  readonly group: Morning['group'];
  readonly days: ChartDay[];
  readonly venueIds: readonly string[];
}

/** Of the whole group, or the same made of one part alone. */
export interface ShownMorning extends Morning {
  /** Undefined for the whole group. */
  readonly part?: PartOfGroup;
}

type Divided = Pick<Morning, 'cities' | 'brands'>;
type PartOfAnswer = Morning['group'] & Pick<PartOfGroup, 'id' | 'days' | 'venueIds'>;

function toPart(grouping: Grouping, name: string, { id, days, venueIds, ...group }: PartOfAnswer): PartOfGroup {
  return { grouping, id, name, group, days, venueIds };
}

/** In the order of the server. Undefined if it is an earlier one, which knows nothing about parts. */
export function partsOf({ cities, brands }: Divided, grouping: Grouping): PartOfGroup[] | undefined {
  if (grouping === 'city') return cities?.map(({ name, ...city }) => toPart(grouping, name, city));
  return brands?.map(({ brands: own, ...set }) => toPart(grouping, own.length === 0 ? texts.withoutBrand : own.map(({ name }) => name).join(' + '), set));
}

export function findPart(morning: Divided, { grouping, id }: NamedPart): PartOfGroup | undefined {
  return partsOf(morning, grouping)?.find((part) => part.id === id);
}

export interface Division {
  readonly grouping: Grouping;
  readonly parts: readonly PartOfGroup[];
}

/** Those that bring something together: one part would be the group once more, and parts of one venue each the list of the venues. */
export function divisionsOf(morning: Divided): Division[] {
  return GROUPINGS.flatMap((grouping) => {
    const parts = partsOf(morning, grouping) ?? [];
    return parts.length > 1 && parts.some(({ venueIds }) => venueIds.length > 1) ? [{ grouping, parts }] : [];
  });
}

/** The wanted one, or the only one that helps. */
export function chooseDivision(divisions: readonly Division[], wanted: Grouping): Division | undefined {
  return divisions.find(({ grouping }) => grouping === wanted) ?? divisions[0];
}

/** In the order of the server. */
export function venuesOf(venues: readonly MorningVenue[], { venueIds }: Pick<PartOfGroup, 'venueIds'>): MorningVenue[] {
  const own = new Set(venueIds);
  return venues.filter(({ id }) => own.has(id));
}

/** The same screen for a part alone. Sales without a venue stay there: they may be those that the part does not see. */
export function morningOfPart(morning: Morning, part: PartOfGroup): ShownMorning {
  return { ...morning, group: part.group, days: part.days, venues: venuesOf(morning.venues, part), part };
}

const plurals = new Intl.PluralRules('ru-RU');
const venueWords: Readonly<Partial<Record<Intl.LDMLPluralRule, string>>> = { one: 'заведение', few: 'заведения', many: 'заведений' };

/** «4 заведения» */
export function countVenues(count: number): string {
  return `${count}\u00A0${venueWords[plurals.select(count)] ?? ''}`;
}
