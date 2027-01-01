import { mappingOf, parseObjects } from '../../support/json.js';
import { Venue } from '../../support/morning-system.js';
import { readShortagePlaces, readToDealWithPlaces } from '../../support/parts-api.js';
import { expect, test } from '../../support/parts-system.js';
import { countOne, groupShop, sellBelowZero, sellStranger } from '../../support/parts-things.js';
import { Shelf } from '../../support/shortages-system.js';
import { SHORTAGES } from '../../support/shortages-api.js';
import { ownName } from '../../support/structure-api.js';
import { TO_DEAL_WITH } from '../../support/to-deal-with-api.js';
import { Desk } from '../../support/to-deal-with-system.js';

/** What the API says about the venue and the city of a thing. */
test.describe.configure({ mode: 'default', timeout: 150_000 });

test('every warehouse with a shortage names its venue and city, and the last count of each venue is told, also of one where nothing is missing', async ({ founder, trade, stock }) => {
  const [north, south, never] = [await founder.city(ownName('Север')), await founder.city(ownName('Юг')), await founder.city()];
  const open = async (cityId: string) => new Venue(trade, { existing: await founder.venue({ cityId }) });
  const [two, exact, uncounted] = [await open(north.id), await open(south.id), await open(never.id)];
  const early = await countOne(two.shop(), '100');
  // Later in another warehouse of the same venue.
  const late = two.shop();
  const salt = await late.goods();
  await late.open([[salt, '10', '10']], 3000);
  await new Shelf(late).count([[salt, '9']], 1);
  const right = await countOne(exact.shop(), '100', '10');
  const common = await countOne(groupShop(trade), '900');

  const { warehouses, lastCounts } = readShortagePlaces(await stock.api.ask(SHORTAGES));
  const placeOf = (id: string) => warehouses.find(({ warehouseId }) => warehouseId === id);
  expect(placeOf(early.shelf.shop.warehouse.id)).toMatchObject({ venueId: two.id, cityName: north.name });
  expect(placeOf(late.warehouse.id)).toMatchObject({ venueId: two.id, cityName: north.name });
  expect(placeOf(common.shelf.shop.warehouse.id)).toMatchObject({ venueId: null, cityName: null });
  expect(placeOf(right.shelf.shop.warehouse.id), 'nothing is missing there').toBeUndefined();
  const countsOf = (venueId: string | null) => lastCounts.filter((one) => one.venueId === venueId).map(({ at }) => at);
  expect(countsOf(two.id), 'one, the latest of all its warehouses').toEqual([late.iso(1)]);
  expect(countsOf(exact.id)).toEqual([right.at]);
  expect(countsOf(uncounted.id)).toEqual([]);
  const ofGroup = countsOf(null);
  expect(ofGroup).toHaveLength(1);
  // Other scenarios count there too, maybe later.
  expect(Date.parse(ofGroup[0] ?? '')).toBeGreaterThanOrEqual(Date.parse(common.at));
});

test('dearer goods, what is below zero and unknown dishes name their city; what belongs to no venue names none', async ({ founder, trade, stock, day }) => {
  const city = await founder.city();
  const venue = new Venue(trade, { existing: await founder.venue({ cityId: city.id }) });
  const [own, common] = [venue.shop(), groupShop(trade)];
  const [ownRise, commonRise] = [await new Desk(own).item(['340', '386']), await new Desk(common).item(['340', '386'])];
  const [ownBelow, commonBelow] = [await sellBelowZero(own, day), await sellBelowZero(common, day)];
  const [ownStranger, commonStranger] = [await sellStranger(own, day), await sellStranger(common, day)];

  const answer = await stock.api.ask(TO_DEAL_WITH);
  const { priceRises, belowZero, unknownDishes } = readToDealWithPlaces(answer);
  const raw = mappingOf(answer.body);
  const ofItem = (all: typeof priceRises, list: 'priceRises' | 'belowZero', itemId: string) => all[parseObjects(JSON.stringify(raw[list])).findIndex((row) => row['stockItemId'] === itemId)];
  const here = { venueId: venue.id, cityName: city.name };
  const nowhere = { venueId: null, cityName: null };
  expect(ofItem(priceRises, 'priceRises', ownRise.id)).toMatchObject(here);
  expect(ofItem(priceRises, 'priceRises', commonRise.id)).toMatchObject(nowhere);
  expect(ofItem(belowZero, 'belowZero', ownBelow.id)).toMatchObject(here);
  expect(ofItem(belowZero, 'belowZero', commonBelow.id)).toMatchObject(nowhere);
  const ofDish = (code: string) => unknownDishes.find(({ dishCodes }) => dishCodes.includes(code));
  expect(ofDish(ownStranger.code)).toMatchObject(here);
  expect(ofDish(commonStranger.code)).toMatchObject(nowhere);
});
