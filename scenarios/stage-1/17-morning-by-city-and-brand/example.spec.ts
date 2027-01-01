import { randomUUID } from 'node:crypto';

import type { Page } from '@playwright/test';

import { connectTill } from '../../support/exchange.js';
import { attachOutputOnFailure } from '../../support/fixtures.js';
import { OVERSPENT, SAVED } from '../../support/morning-pages.js';
import { expect, simpleShop, startOwnSystem, test, tradeOf, Venue, waitPastMidnight } from '../../support/morning-system.js';
import { addRows } from '../../support/old-database.js';
import { openPage } from '../../support/open-page.js';
import { partOf, type PartsMorning, setId } from '../../support/parts-api.js';
import { ALL_GROUP, BY_BRAND, PartsPages, shownRoubles, shownSaved, shownVenueCount } from '../../support/parts-pages.js';
import { checkPart, expectWholeGroup, partsMorning, sell } from '../../support/parts-system.js';
import { countOne } from '../../support/parts-things.js';
import { shownFoodCost } from '../../support/sales-pages.js';
import { shownDay } from '../../support/shifts-page.js';
import { ANNA, OLGA, type StockSystem } from '../../support/stock-system.js';
import { START_TIMEOUT_MS } from '../../support/system.js';

/**
 * The example of the ticket end to end with the training group С in a system of its own: yesterday 5 000 was overspent,
 * 4 500 in Лесногорье, 800 in Верхний Яр, and 300 less than planned in Новоозёрск. A portion costs 100, the target is 20 %
 * everywhere. The scenarios go one after the other.
 */
test.describe.configure({ mode: 'serial', timeout: 150_000 });

const [FOREST, RIVER, LAKE] = ['Лесногорье', 'Верхний Яр', 'Новоозёрск'];
const [CANTEEN, PIES, COFFEE] = ['Самовар', 'Пироги и точка', 'Кофе у окна'];
const BOTH = `${PIES} + ${CANTEEN}`;
/** Portions and what they were sold for: cost less a fifth of it is the overspend. */
const SALES = {
  forestCanteen: ['30', '5000'],
  forestBoth: ['20', '2500'],
  forestCoffee: ['10', '1000'],
  forestPies: ['5', '1500'],
  river: ['10', '1000'],
  lake: ['2', '2500'],
} as const;
type Which = keyof typeof SALES;

let own: StockSystem | undefined;
const venues = new Map<Which, Venue>();
const missing = new Map<'forest' | 'river', string>();

function running(): StockSystem {
  if (!own) throw new Error('The system of this file has not been started');
  return own;
}

function which(city: string, brands: readonly string[]): Which {
  if (city === RIVER) return 'river';
  if (city === LAKE) return 'lake';
  if (brands.length === 2) return 'forestBoth';
  if (brands.includes(CANTEEN)) return 'forestCanteen';
  return brands.includes(PIES) ? 'forestPies' : 'forestCoffee';
}

function venue(name: Which): Venue {
  const found = venues.get(name);
  if (!found) throw new Error(`There is no venue ${name}`);
  return found;
}

test.beforeAll(async ({ checkout }) => {
  test.setTimeout(START_TIMEOUT_MS + 240_000);
  await waitPastMidnight();
  own = await startOwnSystem(checkout);
  const { system } = own;
  const { exitCode, output } = await system.runCommand('group:create', 'C');
  expect(exitCode, output).toBe(0);
  await connectTill(system.ports, checkout.directory).configure({ licensePlaces: 3 });
  // The helpers of the earlier tickets write in the name of people of group М and hang their dishes on a brand of hers.
  addRows(own.container, 'rms.users', [ANNA, OLGA].map((name, index) => ({ id: randomUUID(), name, position: index === 0 ? 'управляющий' : 'владелец' })));
  addRows(own.container, 'rms.brands', [{ id: randomUUID(), name: 'Лукошко Пицца' }]);
  const trade = tradeOf(own);
  const { day, venues: shown } = await partsMorning(own.api);
  for (const one of shown) {
    const key = which(one.city, one.brandNames);
    const wrapped = new Venue(trade, { existing: one });
    const { shop, dish } = await simpleShop(wrapped, day);
    const [portions, sum] = SALES[key];
    await sell({ venue: wrapped, shop, dish }, [day, portions, sum]);
    await wrapped.plan('20');
    venues.set(key, wrapped);
  }
  for (const [key, of, price] of [['forest', 'forestCoffee', '100'], ['river', 'river', '700']] as const) missing.set(key, (await countOne(venue(of).shop(), price)).item.name);
});
test.afterEach(async ({}, testInfo) => {
  if (own) await attachOutputOnFailure(testInfo, own.system);
});
test.afterAll(() => own?.system.destroy());

const pagesOf = (page: Page) => new PartsPages(page, running().system.webUrl);
const cityId = (morning: PartsMorning, name: string) => morning.cities.find((city) => city.name === name)?.id ?? '';
const setOf = (morning: PartsMorning, names: string) => morning.brands.find((part) => part.brands.map((brand) => brand.name).join(' + ') === names)?.id ?? '';
const inForest: readonly Which[] = ['forestCanteen', 'forestBoth', 'forestCoffee', 'forestPies'];
const names = (keys: readonly Which[]) => keys.map((key) => venue(key).name);
const literal = (text: string) => new RegExp(text.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`));

test('through the API: 4 500 + 800 − 300 = 5 000, by city and by brand, each part counted from its venues alone', async () => {
  const morning = await partsMorning(running().api);
  expect(venues.size).toBe(6);
  expect(morning.group.overspend).toBe('5000');
  expect(morning.cities.map(({ name, venueIds, overspend }) => [name, venueIds.length, overspend])).toEqual([[FOREST, 4, '4500'], [RIVER, 1, '800'], [LAKE, 1, '-300']]);
  expect(morning.brands.map(({ brands, overspend }) => [brands.map(({ name }) => name).join(' + '), overspend])).toEqual([[CANTEEN, '2800'], [BOTH, '1500'], [COFFEE, '500'], [PIES, '200']]);
  checkPart(partOf(morning.cities, cityId(morning, FOREST)), inForest.map(venue), morning.day, FOREST);
  checkPart(partOf(morning.cities, cityId(morning, RIVER)), [venue('river')], morning.day, RIVER);
  checkPart(partOf(morning.cities, cityId(morning, LAKE)), [venue('lake')], morning.day, LAKE);
  checkPart(partOf(morning.brands, setOf(morning, CANTEEN)), [venue('forestCanteen'), venue('river')], morning.day, CANTEEN);
  checkPart(partOf(morning.brands, setOf(morning, COFFEE)), [venue('forestCoffee'), venue('lake')], morning.day, COFFEE);
  const both = morning.brands.find(({ id }) => id === setOf(morning, BOTH));
  expect(both?.id).toBe(setId(...(both?.brands.map(({ id }) => id) ?? [])));
  expectWholeGroup(morning, morning.cities, 'by city');
  expectWholeGroup(morning, morning.brands, 'by brand');
});

test('the list shows the cities with their own totals, the largest overspend first, and their venues below them', async ({ page }) => {
  const morning = await partsMorning(running().api);
  const pages = pagesOf(page);
  await pages.openMorning();
  const rows = [
    [FOREST, [shownVenueCount(4), shownRoubles(10_000), shownFoodCost('65'), shownRoubles(4500)]],
    [RIVER, [shownVenueCount(1), shownRoubles(1000), shownFoodCost('100'), shownRoubles(800)]],
    [LAKE, [shownVenueCount(1), shownRoubles(2500), shownFoodCost('8'), shownSaved(300)]],
  ] as const;
  for (const [name, figures] of rows) {
    const row = await pages.waitForBlock([literal(name), ...figures]);
    for (const other of venues.values()) expect(row.text, 'the row of a city, not the card').not.toContain(other.name);
  }
  await pages.expectChosenGrouping('cities');
  expect(await pages.partIds('cities')).toEqual([FOREST, RIVER, LAKE].map((name) => cityId(morning, name)));
  expect(await pages.partIds('brands')).toEqual([]);
  const order = [FOREST, ...names(inForest), RIVER, ...names(['river']), LAKE, ...names(['lake'])];
  expect(await pages.standingOrder(order)).toEqual(order);
  await test.info().attach('by city', { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });
});

test('a press on Лесногорье shows the same morning for its four venues alone, at an address of its own', async ({ page, context }) => {
  const morning = await partsMorning(running().api);
  const id = cityId(morning, FOREST);
  const pages = pagesOf(page);
  await pages.openMorning();
  await (await pages.linkTo(`/cities/${id}`)).click();

  const expectForest = async (shown: PartsPages): Promise<void> => {
    await shown.expectAddress(`/cities/${id}`);
    await shown.expectHeading(new RegExp(`^${FOREST}: вчера, `), shownDay(morning.day));
    await shown.expectText(literal(names(['forestPies'])[0] ?? ''));
    const bright = await shown.brightText();
    expect(bright).toMatch(OVERSPENT);
    expect(bright).toMatch(shownRoubles(4500));
    expect(bright).not.toMatch(SAVED);
    for (const name of names(inForest)) await shown.expectText(literal(name));
    for (const name of names(['river', 'lake'])) await shown.expectNoText(literal(name));
    await shown.expectText(literal(missing.get('forest') ?? ''));
    await shown.expectNoText(literal(missing.get('river') ?? ''));
    expect(bright, 'not the sum of the group').not.toMatch(shownRoubles(5000));
    await shown.expectNoSwitch();
    await expect(shown.main.getByRole('link', { name: ALL_GROUP })).toHaveAttribute('href', '/');
    await expect(shown.page.getByRole('banner').getByRole('link', { name: 'Утро', exact: true })).toHaveAttribute('aria-current', /.+/);
  };
  await expectForest(pages);
  await test.info().attach('a city', { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });

  await page.goBack();
  await pages.expectAddress('/');
  await pages.expectText(literal(names(['lake'])[0] ?? ''));

  const tab = pagesOf(await context.newPage());
  await openPage(tab.page, `${running().system.webUrl}cities/${id}`);
  await expectForest(tab);
  await openPage(tab.page, tab.page.url());
  await expectForest(tab);
  await tab.main.getByRole('link', { name: ALL_GROUP }).click();
  await tab.expectAddress('/');
});

test('the list switches to brands, this browser remembers it, and a brand opens like a city', async ({ page, context }) => {
  const morning = await partsMorning(running().api);
  const pages = pagesOf(page);
  await pages.openMorning();
  await pages.switchButton(BY_BRAND).click();
  await pages.expectChosenGrouping('brands');
  const ids = [CANTEEN, BOTH, COFFEE, PIES].map((name) => setOf(morning, name));
  await expect.poll(() => pages.partIds('brands')).toEqual(ids);
  expect(await pages.partIds('cities')).toEqual([]);
  await pages.waitForBlock([literal(BOTH), shownVenueCount(1), shownRoubles(2500), shownFoodCost('80'), shownRoubles(1500)]);
  await pages.waitForBlock([literal(COFFEE), shownVenueCount(2), shownRoubles(3500), shownRoubles(500)]);

  const tab = pagesOf(await context.newPage());
  await tab.openMorning();
  await tab.expectChosenGrouping('brands');
  await openPage(page, running().system.webUrl);
  await pages.expectChosenGrouping('brands');

  const id = setOf(morning, BOTH);
  await (await pages.linkTo(`/brands/${id}`)).click();
  await pages.expectAddress(`/brands/${id}`);
  await pages.expectHeading(new RegExp(`^${PIES} \\+ ${CANTEEN}: вчера, `));
  await pages.expectText(literal(names(['forestBoth'])[0] ?? ''));
  expect(await pages.brightText()).toMatch(shownRoubles(1500));
  for (const name of names(['forestCanteen', 'forestPies', 'river', 'lake'])) await pages.expectNoText(literal(name));
  await openPage(page, page.url());
  await pages.expectHeading(new RegExp(`^${PIES} \\+ ${CANTEEN}: вчера, `));
});
