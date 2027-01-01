/** Ticket 17: cities and brands of the scenario's own, with venues that sell, and what their part has to say. */
import { expect } from '@playwright/test';

import { allDigits, fraction, sumOf } from './exact-morning.js';
import { dayAfter } from './kitchen-api.js';
import { type ChartDay, MORNING, SHOWN_DAYS } from './morning-api.js';
import { expectedGroup, figuresIn, minutesTo, simpleShop, Venue } from './morning-system.js';
import { type Part, type PartsMorning, readPartsMorning } from './parts-api.js';
import type { Shop, TradeDish } from './sales-system.js';
import type { Named, StockApi } from './stock-api.js';
import { newId, ownName, type VenueBody } from './structure-api.js';
import type { Founder } from './structure-system.js';

export { expect } from '@playwright/test';
export { test } from './structure-system.js';

export async function partsMorning(api: StockApi): Promise<PartsMorning> {
  return readPartsMorning(await api.ask(MORNING));
}

/** Two brands whose ids stand in the other order than their names. */
export async function twoBrands(founder: Founder): Promise<readonly [Named, Named]> {
  const [low = '', high = ''] = [newId(), newId()].toSorted();
  const user = await founder.user();
  const first = await founder.add('brand', { id: high, name: ownName('Арбуз'), umbrellaBrandId: null }, user);
  const second = await founder.add('brand', { id: low, name: ownName('Яблоко'), umbrellaBrandId: null }, user);
  return [first, second];
}

/** So many portions that cost 100 each, sold for so much. */
export type Sale = readonly [day: string, portions: string, sum: string];

export interface Trading {
  readonly venue: Venue;
  readonly body: VenueBody;
  readonly shop: Shop;
  readonly item: Named;
  readonly dish: TradeDish;
}

interface Opening {
  readonly founder: Founder;
  readonly trade: Venue['trade'];
  readonly cityId: string;
  readonly brandIds: readonly string[];
  readonly day: string;
  readonly sales?: readonly Sale[];
  readonly percent?: string;
  readonly price?: string;
  readonly portion?: string;
  readonly name?: string;
}

/** A venue that is added like the owner does it, and that has a till which has sold this. */
export async function openVenue({ founder, trade, cityId, brandIds, day, sales = [], percent, price, portion, name }: Opening): Promise<Trading> {
  const body = await founder.venue({ cityId, brandIds, ...(name !== undefined && { name }) });
  const venue = new Venue(trade, { existing: body });
  const { shop, item, dish } = await simpleShop(venue, day, { ...(price !== undefined && { price }), ...(portion !== undefined && { portion }) });
  if (sales.length > 0) await sell({ venue, shop, dish }, ...sales);
  if (percent !== undefined) await venue.plan(percent);
  return { venue, body, shop, item, dish };
}

export async function sell({ venue, shop, dish }: Pick<Trading, 'venue' | 'shop' | 'dish'>, ...sales: readonly Sale[]): Promise<void> {
  await venue.sell(shop, ...shop.tillShifts, ...sales.map(([on, portions, sum]) => venue.dayShift(shop, on, [shop.receipt(minutesTo(shop, `${on}T12:00:00`), shop.line(dish, portions, sum))])));
}

export function daysOfVenues(venues: readonly Venue[], day: string): ChartDay[] {
  return Array.from({ length: SHOWN_DAYS }, (_day, index): ChartDay => {
    const on = dayAfter(day, index + 1 - SHOWN_DAYS);
    const { state, revenue, foodCost, revenueWithoutCost, overspend, target } = expectedGroup(venues, on);
    return { day: on, state, revenue, foodCost, revenueWithoutCost, overspend, target };
  });
}

/** Every figure of the part and every day of its chart, counted from the sales of its venues alone. */
export function checkPart(part: Part, venues: readonly Venue[], day: string, message: string): void {
  expect(part.venueIds.toSorted(), `${message}: the venues`).toEqual(venues.map(({ id }) => id).toSorted());
  expect({ ...figuresIn(part), target: part.target }, message).toEqual(expectedGroup(venues, day));
  expect(part.days, `${message}: the chart`).toEqual(daysOfVenues(venues, day));
}

const COUNTS = ['shiftCount', 'openShiftCount', 'receiptCount'] as const;
const MONEY = ['revenue', 'comparedRevenue', 'cost', 'revenueWithoutCost', 'overspend'] as const;

function total(amounts: readonly (string | null)[]): string | null {
  const known = amounts.flatMap((amount) => (amount === null ? [] : [fraction(amount)]));
  return known.length === 0 ? null : allDigits(sumOf(known));
}

/**
 * All parts of one grouping together are the group, to the last digit, on yesterday and on every day of the chart. Only
 * when nothing is being calculated.
 */
export function expectWholeGroup({ group, venues, days }: PartsMorning, parts: readonly Part[], message: string): void {
  expect(parts.flatMap(({ venueIds }) => venueIds).toSorted(), `${message}: every venue in one part and no other`).toEqual(venues.map(({ id }) => id).toSorted());
  for (const name of COUNTS) expect(parts.reduce((sum, part) => sum + part[name], 0), `${message}: ${name}`).toBe(group[name]);
  for (const name of MONEY) expect(total(parts.map((part) => part[name])), `${message}: ${name}`).toBe(group[name]);
  for (const [index, ofGroup] of days.entries()) {
    const ofParts = parts.map((part) => part.days[index]);
    expect(ofParts.map((one) => one?.day), message).toEqual(parts.map(() => ofGroup.day));
    for (const name of ['revenue', 'revenueWithoutCost', 'overspend'] as const) {
      expect(total(ofParts.map((one) => one?.[name] ?? null)), `${message}: ${name} on ${ofGroup.day}`).toBe(ofGroup[name]);
    }
  }
}
