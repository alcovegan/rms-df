import type { Page } from '@playwright/test';

import { query } from '../../support/database.js';
import { attachOutputOnFailure } from '../../support/fixtures.js';
import { createGroup, expect, startOwnSystem, test, tradeOf, Venue, waitPastMidnight } from '../../support/morning-system.js';
import { readShortagePlaces, readToDealWithPlaces, setId } from '../../support/parts-api.js';
import { PartsPages } from '../../support/parts-pages.js';
import { partsMorning } from '../../support/parts-system.js';
import { countOne, sellBelowZero } from '../../support/parts-things.js';
import { SHORTAGES } from '../../support/shortages-api.js';
import type { StockSystem } from '../../support/stock-system.js';
import { START_TIMEOUT_MS } from '../../support/system.js';
import { TO_DEAL_WITH } from '../../support/to-deal-with-api.js';

/** The training group М: one city and three brands with one venue each. Nothing is grouped, and nothing is new on the screen. */
test.describe.configure({ mode: 'serial', timeout: 120_000 });

const PIZZA = 'Пицца на Речной';
let own: StockSystem | undefined;
test.beforeAll(async ({ checkout }) => {
  test.setTimeout(START_TIMEOUT_MS);
  await waitPastMidnight();
  own = await startOwnSystem(checkout);
  await createGroup(own);
});
test.afterEach(async ({}, testInfo) => {
  if (own) await attachOutputOnFailure(testInfo, own.system);
});
test.afterAll(() => own?.system.destroy());

function running(): StockSystem {
  if (!own) throw new Error('The system of this file has not been started');
  return own;
}

async function expectPlainScreen(page: Page): Promise<void> {
  const pages = new PartsPages(page, running().system.webUrl);
  await pages.openMorning();
  await pages.expectText(new RegExp(PIZZA));
  await pages.expectNoSwitch();
  expect(await pages.partIds('cities')).toEqual([]);
  expect(await pages.partIds('brands')).toEqual([]);
  expect(await pages.venuesText()).not.toMatch(/\d заведени[еяй]/i);
}

test('the answer has one city and three sets of brands, but the screen looks as it did', async ({ page }) => {
  const morning = await partsMorning(running().api);
  expect(morning.cities.map(({ name, venueIds }) => [name, venueIds.length])).toEqual([['Приозёрск', 3]]);
  expect(morning.brands.map(({ venueIds }) => venueIds.length)).toEqual([1, 1, 1]);
  for (const part of morning.brands) expect(part.id).toBe(setId(...part.brands.map(({ id }) => id)));
  expect(query(running().container, 'select count(*) from rms.points_of_sale'), 'М has its one till').toBe('1');
  await expectPlainScreen(page);
});

test('with one city no thing names it: it would tell nothing', async ({ page }) => {
  const trade = tradeOf(running());
  const day = (await partsMorning(running().api)).day;
  const found = (await partsMorning(running().api)).venues.find(({ name }) => name === PIZZA);
  if (!found) throw new Error('Group М has a pizza venue');
  const venue = new Venue(trade, { existing: found });
  const shop = venue.shop();
  const missing = await countOne(shop, '100');
  const below = await sellBelowZero(shop, day);
  const { warehouses } = readShortagePlaces(await running().api.ask(SHORTAGES));
  expect(warehouses.find(({ warehouseId }) => warehouseId === shop.warehouse.id)).toMatchObject({ venueId: found.id, cityName: null });
  const { belowZero } = readToDealWithPlaces(await running().api.ask(TO_DEAL_WITH));
  expect(belowZero).toMatchObject([{ venueId: found.id, cityName: null }]);
  await expectPlainScreen(page);
  const pages = new PartsPages(page, running().system.webUrl);
  for (const item of [missing.item, below]) await pages.expectText(new RegExp(item.name));
  await pages.expectText(new RegExp(`${shop.warehouse.name}, ${PIZZA}`));
  await pages.expectNoText(new RegExp(`${shop.warehouse.name}, ${PIZZA}, Приозёрск`));
});
