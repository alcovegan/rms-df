import { addCopyOfRow, query } from '../../support/database.js';
import { dayAfter } from '../../support/kitchen-api.js';
import { minutesTo, Venue } from '../../support/morning-system.js';
import { addRows } from '../../support/old-database.js';
import { type Part, partOf, setId, WITHOUT_BRAND } from '../../support/parts-api.js';
import { checkPart, daysOfVenues, expect, expectWholeGroup, openVenue, partsMorning, test, twoBrands } from '../../support/parts-system.js';
import { Shop } from '../../support/sales-system.js';
import { newId, ownName } from '../../support/structure-api.js';

/**
 * Cities and sets of brands through the API. Every scenario takes cities and brands of its own, so all venues of such a part
 * are known to it, and its figures are counted in fractions from their sales alone.
 */
test.describe.configure({ mode: 'default', timeout: 150_000 });

test('a city tells the figures of its venues alone, on every day of its chart', async ({ founder, trade, stock, day }) => {
  const [city, other, brand] = [await founder.city(), await founder.city(), await founder.brand()];
  const own = { founder, trade, cityId: city.id, brandIds: [brand.id], day };
  // 340 * 0.15 = 51 a portion: 510 of 4500 at 13 % is a saving, 51 of 100.5 at 31 % a fraction too much, and one venue has not worked.
  const saving = await openVenue({ ...own, price: '340', portion: '0.15', percent: '13', sales: [[day, '10', '4500'], [dayAfter(day, -7), '8', '3600'], [dayAfter(day, -3), '4', '1700']] });
  const over = await openVenue({ ...own, price: '340', portion: '0.15', percent: '31', sales: [[day, '1', '100.5'], [dayAfter(day, -27), '2', '900']] });
  const closed = await openVenue({ ...own, percent: '20', sales: [[dayAfter(day, -2), '2', '800'], [dayAfter(day, -7), '1', '333.33']] });
  const elsewhere = await openVenue({ ...own, cityId: other.id, percent: '20', sales: [[day, '9', '1000']] });
  const morning = await partsMorning(stock.api);
  const part = partOf(morning.cities, city.id);
  expect(part.name).toBe(city.name);
  checkPart(part, [saving.venue, over.venue, closed.venue], day, 'the city');
  checkPart(partOf(morning.cities, other.id), [elsewhere.venue], day, 'the other city');
  for (const { venue } of [saving, over, closed]) expect(morning.cityIds.get(venue.id), venue.name).toBe(city.id);
  expect(morning.cityIds.get(elsewhere.venue.id)).toBe(other.id);
});

test('a venue with a revenue and without a target leaves its city without one, and what has no cost is told as with the group', async ({ founder, trade, stock, day }) => {
  const [city, other, brand] = [await founder.city(), await founder.city(), await founder.brand()];
  const own = { founder, trade, cityId: city.id, brandIds: [brand.id], day };
  const planned = await openVenue({ ...own, percent: '20', sales: [[day, '5', '1000']] });
  const bare = await openVenue({ ...own, sales: [[day, '1', '400']] });
  const pasta = bare.shop.bareDish({ price: '700' });
  await bare.venue.sell(bare.shop, ...bare.shop.tillShifts, bare.venue.dayShift(bare.shop, day, [bare.shop.receipt(minutesTo(bare.shop, `${day}T18:00:00`), bare.shop.line(pasta, '1'))], { openedAt: `${day}T17:00:00`, closedAt: null }));
  const whole = await openVenue({ ...own, cityId: other.id, percent: '20', sales: [[day, '5', '1000']] });
  const morning = await partsMorning(stock.api);
  const part = partOf(morning.cities, city.id);
  expect(part).toMatchObject({ target: null, deviation: null, revenue: '2100', revenueWithoutCost: '700', overspend: '300', openShiftCount: 1 });
  checkPart(part, [planned.venue, bare.venue], day, 'without a target');
  expect(partOf(morning.cities, other.id)).toMatchObject({ target: '20', overspend: '300', deviation: '30' });
  checkPart(partOf(morning.cities, other.id), [whole.venue], day, 'with a target');
});

test('venues with exactly the same brands are one part: a venue with two brands is counted there and in neither of the single ones', async ({ founder, trade, stock, day }) => {
  const [first, second] = await twoBrands(founder);
  const city = await founder.city();
  const own = { founder, trade, cityId: city.id, day, percent: '20' };
  const both = await openVenue({ ...own, brandIds: [second.id, first.id], sales: [[day, '7', '2000'], [dayAfter(day, -7), '1', '500']] });
  const alsoBoth = await openVenue({ ...own, brandIds: [first.id, second.id], sales: [[day, '1', '1000']] });
  const onlyFirst = await openVenue({ ...own, brandIds: [first.id], sales: [[day, '3', '900']] });
  const onlySecond = await openVenue({ ...own, brandIds: [second.id], sales: [[day, '4', '1100']] });
  const morning = await partsMorning(stock.api);
  const sets = [
    [setId(first.id, second.id), [first, second], [both, alsoBoth]],
    [setId(first.id), [first], [onlyFirst]],
    [setId(second.id), [second], [onlySecond]],
  ] as const;
  for (const [id, brands, venues] of sets) {
    const part = partOf(morning.brands, id);
    expect(part.brands, 'by name, whatever the ids are').toEqual(brands.map(({ id: brandId, name }) => ({ id: brandId, name })));
    checkPart(part, venues.map(({ venue }) => venue), day, brands.map(({ name }) => name).join(' + '));
    for (const { venue } of venues) expect(morning.venues.find(({ id: venueId }) => venueId === venue.id)?.brandNames).toEqual(brands.map(({ name }) => name));
  }
  expect(morning.brands.filter(({ brands }) => brands.some(({ id }) => id === first.id || id === second.id))).toHaveLength(3);
});

test('all cities together are the group, and so are all brands, to the last digit and on every day; shifts without a venue are in no part', async ({ founder, trade, stock, day }) => {
  const [first, second] = await twoBrands(founder);
  const [city, empty] = [await founder.city(), await founder.city()];
  const own = { founder, trade, cityId: city.id, day, price: '340', portion: '0.15', percent: '13.7' };
  await openVenue({ ...own, brandIds: [first.id, second.id], sales: [[day, '10', '4500.55'], [dayAfter(day, -5), '3', '999.99']] });
  await openVenue({ ...own, brandIds: [second.id], sales: [[day, '1', '3000.01'], [dayAfter(day, -7), '2', '500']] });
  await openVenue({ founder, trade, cityId: city.id, brandIds: [first.id], day, sales: [[day, '2', '700']] });
  const before = await partsMorning(stock.api);
  // A till that nobody knows.
  const lost = new Shop(trade, { isUnknown: true });
  const dish = lost.bareDish({ price: '1000' });
  const helper = new Venue(trade, { existing: { id: '', name: 'никакое' } });
  await helper.sell(lost, helper.dayShift(lost, day, [lost.receipt(minutesTo(lost, `${day}T12:00:00`), lost.line(dish, '2'))]));
  const morning = await partsMorning(stock.api);
  expect(morning.unassigned.shiftCount).toBe(before.unassigned.shiftCount + 1);
  expectWholeGroup(morning, morning.cities, 'by city');
  expectWholeGroup(morning, morning.brands, 'by brand');
  expect(morning.cities.map(({ id }) => id), 'a city without a venue is none').not.toContain(empty.id);
  expect(morning.cities.every(({ venueIds }) => venueIds.length > 0) && morning.brands.every(({ venueIds }) => venueIds.length > 0)).toBe(true);
  for (const { id, venueIds, name } of morning.cities) for (const venueId of venueIds) expect(morning.cityIds.get(venueId), name).toBe(id);
  for (const part of morning.brands) {
    expect(part.id).toBe(setId(...part.brands.map((brand) => brand.id)));
    for (const venueId of part.venueIds) expect(morning.venues.find(({ id }) => id === venueId)?.brandNames.toSorted()).toEqual(part.brands.map(({ name }) => name).toSorted());
  }
});

test('the largest overspend stands first, then the savings, and parts about which nothing can be said by name', async ({ founder, trade, stock, day }) => {
  const brand = await founder.brand();
  const withFigures = async (percent: string | undefined, sum: string, name: string): Promise<string> => {
    const city = await founder.city(name);
    await openVenue({ founder, trade, cityId: city.id, brandIds: [brand.id], day, sales: [[day, '5', sum]], ...(percent !== undefined && { percent }) });
    return city.id;
  };
  // 500 of cost: at 20 % of 1000 300 too much, of 2000 100, of 5000 500 less than planned. The names say the opposite.
  const lastByName = await withFigures(undefined, '1000', ownName('Яяя'));
  const saving = await withFigures('20', '5000', ownName('Ааа'));
  const small = await withFigures('20', '2000', ownName('Ббб'));
  const large = await withFigures('20', '1000', ownName('Ввв'));
  const firstByName = await withFigures(undefined, '9000', ownName('Аааа'));
  const { cities, brands } = await partsMorning(stock.api);
  const mine = [lastByName, saving, small, large, firstByName];
  expect(cities.map(({ id }) => id).filter((id) => mine.includes(id))).toEqual([large, small, saving, firstByName, lastByName]);
  const expectRanked = (parts: readonly Part[]) => {
    const overspends = parts.map(({ overspend }) => (overspend === null ? null : Number(overspend)));
    const known = overspends.filter((one) => one !== null);
    expect(overspends.slice(0, known.length), 'those without one come last').toEqual(known.toSorted((one, other) => other - one));
  };
  expectRanked(cities);
  expectRanked(brands);
});

test('a venue added today stands below its city and brand at once; a brand taken on today waits; without a brand it is «none»', async ({ founder, trade, stock, day }) => {
  const [city, brand, later] = [await founder.city(), await founder.brand(), await founder.brand()];
  const venue = await founder.venue({ cityId: city.id, brandIds: [brand.id] });
  let morning = await partsMorning(stock.api);
  expect(partOf(morning.cities, city.id).venueIds).toEqual([venue.id]);
  expect(partOf(morning.brands, setId(brand.id)).venueIds).toEqual([venue.id]);
  expect(partOf(morning.brands, setId(brand.id))).toMatchObject({ revenue: null, overspend: null, target: null, shiftCount: 0, state: 'calculated' });
  expect(morning.venues.find(({ id }) => id === venue.id)?.brandNames).toEqual([brand.name]);

  // One that has had a brand on the day of the morning keeps that set, whatever begins today.
  const old = await openVenue({ founder, trade, cityId: city.id, brandIds: [brand.id], day });
  query(trade.container, `update rms.venue_brands set starts_on = '${dayAfter(day, -100)}' where venue_id = '${old.venue.id}'`);
  addRows(trade.container, 'rms.venue_brands', [{ venue_id: old.venue.id, brand_id: later.id, starts_on: dayAfter(day, 1) }]);
  const bare = { id: newId(), name: ownName('Без вывески') };
  addCopyOfRow(trade.container, 'rms.venues', bare);
  morning = await partsMorning(stock.api);
  expect(partOf(morning.brands, setId(brand.id)).venueIds.toSorted()).toEqual([venue.id, old.venue.id].toSorted());
  expect(morning.brands.map(({ id }) => id)).not.toContain(setId(brand.id, later.id));
  const none = partOf(morning.brands, WITHOUT_BRAND);
  expect(none.brands).toEqual([]);
  expect(none.venueIds).toContain(bare.id);
  expect(morning.venues.find(({ id }) => id === bare.id)?.brandNames).toEqual([]);
});

test('a city is made of its venues of now for all 28 days: a venue that moves today takes its history along', async ({ founder, trade, stock, day }) => {
  const [from, to, brand] = [await founder.city(), await founder.city(), await founder.brand()];
  const own = { founder, trade, cityId: from.id, brandIds: [brand.id], day, percent: '20' };
  const staying = await openVenue({ ...own, sales: [[day, '1', '1000'], [dayAfter(day, -10), '2', '700']] });
  const moving = await openVenue({ ...own, sales: [[day, '6', '900'], [dayAfter(day, -20), '3', '800']] });
  checkPart(partOf((await partsMorning(stock.api)).cities, from.id), [staying.venue, moving.venue], day, 'both');
  const { name, address } = moving.body;
  const answer = await founder.api.put('venue', moving.venue.id, { name, address, cityId: to.id, seen: { name, address, cityId: from.id } }, await founder.user());
  expect(answer.status).toBe(200);
  const morning = await partsMorning(stock.api);
  checkPart(partOf(morning.cities, from.id), [staying.venue], day, 'left behind');
  expect(partOf(morning.cities, to.id).days, 'the days before it moved too').toEqual(daysOfVenues([moving.venue], day));
  checkPart(partOf(morning.cities, to.id), [moving.venue], day, 'moved');
  expect(morning.cityIds.get(moving.venue.id)).toBe(to.id);
});
