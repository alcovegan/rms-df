import type { ExactNumber } from '../lib/exact-number.ts';
import type { MorningVenue, UnknownCost } from './ask-morning.ts';
import { findMissingPart, type Sign, signOfMoney } from './numbers.ts';
import type { ShownMorning } from './parts.ts';

/** What the bright card has to say about yesterday. One thing at a time: the first that keeps the overspend from being told. */
export type OverspendView =
  | { readonly kind: 'no_till' | 'no_shift' }
  /** Somebody has sold something, and RMS does not know in which venue. */
  | { readonly kind: 'unassigned'; readonly revenue: ExactNumber }
  /** The same on the page of a part: maybe its venues have sold it, maybe others. The screen of the whole group tells more. */
  | { readonly kind: 'maybe_unassigned' }
  /** `waitsFor`: only if there are other venues, whose figures are there already. */
  | { readonly kind: 'calculating'; readonly waitsFor: readonly string[] }
  | { readonly kind: 'unknown_cost'; readonly unknownCosts: readonly UnknownCost[] }
  /** The products have a cost, and nobody has said what it may be. */
  | { readonly kind: 'no_target'; readonly venues: readonly MorningVenue[] }
  | ComparedView;

export interface ComparedView {
  readonly kind: 'compared';
  readonly overspend: ExactNumber;
  readonly sign: Sign;
  /** The venue that has overspent most. Undefined if none has. */
  readonly worst: MorningVenue | undefined;
  /** Whether other venues can be compared with their target too: one alone is not «the most» of anything. */
  readonly isAmongOthers: boolean;
  /** The group has other venues, so it has to be said which one it is about. */
  readonly isOneOfGroup: boolean;
  /** Where «Посмотреть» leads. */
  readonly look: MorningVenue | undefined;
  /** Some dishes have no cost, and the sum says nothing about them. */
  readonly isIncomplete: boolean;
  /** Venues that have worked and are not in the sum. */
  readonly leftOut: readonly string[];
}

function hasOverspent({ overspend }: MorningVenue): boolean {
  return overspend !== null && signOfMoney(overspend) > 0;
}

export function describeOverspend({ group, venues, unassigned, part }: Pick<ShownMorning, 'group' | 'venues' | 'unassigned' | 'part'>): OverspendView {
  const worked = venues.filter(({ shiftCount }) => shiftCount > 0);
  if (group.shiftCount === 0 && unassigned.shiftCount > 0 && part) return { kind: 'maybe_unassigned' };
  if (group.shiftCount === 0 && unassigned.shiftCount > 0 && unassigned.revenue !== null) return { kind: 'unassigned', revenue: unassigned.revenue };
  if (group.shiftCount === 0) return { kind: venues.some(({ hasTill }) => hasTill) ? 'no_shift' : 'no_till' };
  if (group.state === 'calculating') {
    return { kind: 'calculating', waitsFor: worked.length > 1 ? worked.filter(({ state }) => state === 'calculating').map(({ name }) => name) : [] };
  }
  if (group.overspend === null) {
    const withoutTarget = worked.filter(({ cost, target }) => cost !== null && target === null);
    return withoutTarget.length > 0 ? { kind: 'no_target', venues: withoutTarget } : { kind: 'unknown_cost', unknownCosts: worked.flatMap(({ unknownCosts }) => unknownCosts) };
  }
  // The server puts the largest overspend first.
  const compared = worked.filter(({ overspend }) => overspend !== null);
  const worst = compared.find(hasOverspent);
  const isAmongOthers = compared.length > 1;
  return {
    kind: 'compared',
    overspend: group.overspend,
    sign: signOfMoney(group.overspend),
    worst,
    isAmongOthers,
    isOneOfGroup: venues.length > 1,
    look: worst ?? (isAmongOthers ? undefined : compared[0]),
    isIncomplete: compared.some(({ revenueWithoutCost }) => findMissingPart(revenueWithoutCost) !== undefined),
    leftOut: worked.filter(({ overspend }) => overspend === null).map(({ name }) => name),
  };
}

const MOST_CAUSES = 2;

/** The page of the venue names all of them. */
export function mainCauses({ causes }: Pick<MorningVenue, 'causes'>): MorningVenue['causes'] {
  return causes.slice(0, MOST_CAUSES);
}
