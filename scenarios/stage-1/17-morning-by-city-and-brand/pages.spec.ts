import type { Page } from '@playwright/test';

import { Venue } from '../../support/morning-system.js';
import { openPage } from '../../support/open-page.js';
import { ALL_GROUP, NEVER_COUNTED_HERE, PartsPages, shownRoubles } from '../../support/parts-pages.js';
import { countOne, groupShop, rename } from '../../support/parts-things.js';
import { expect, openVenue, test } from '../../support/parts-system.js';
import { WHO_REVIEWED } from '../../support/shortages-pages.js';
import { OLGA, type StockSystem } from '../../support/stock-system.js';
import { ownName } from '../../support/structure-api.js';
import { Desk } from '../../support/to-deal-with-system.js';

/** Shortages and things to deal with inside of a city, with real things of the running system. */
test.describe.configure({ mode: 'default', timeout: 150_000 });

const pagesOf = (stock: StockSystem, page: Page) => new PartsPages(page, stock.system.webUrl);
const literal = (text: string) => new RegExp(text.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`));
/** On the lists the warehouse may be a heading with the rest below it. */
const placeOf = (...names: readonly string[]) => new RegExp(names.map((name) => literal(name).source).join(String.raw`[,\s]+`));

/** Two cities with a venue each and a warehouse of the whole group, everywhere something is missing and something has become dearer. */
async function twoCities(founder: Parameters<typeof openVenue>[0]['founder'], trade: Parameters<typeof openVenue>[0]['trade']) {
  const [north, south] = [await founder.city(ownName('Север')), await founder.city(ownName('Юг'))];
  const open = async (cityId: string, price: string) => {
    const venue = new Venue(trade, { existing: await founder.venue({ cityId }) });
    const shop = venue.shop();
    const missing = await countOne(shop, price);
    const dearer = await new Desk(shop).item(['340', '386']);
    return { venue, shop, missing, dearer };
  };
  const shop = groupShop(trade);
  const common = { shop, missing: await countOne(shop, '900'), dearer: await new Desk(shop).item(['340', '386']) };
  return { north, south, here: await open(north.id, '111'), there: await open(south.id, '700'), common };
}

test('the morning of a city has the shortages and the things to deal with of its venues alone, each with warehouse, venue and city', async ({ page, founder, trade, stock }) => {
  const { north, here, there, common } = await twoCities(founder, trade);
  const pages = pagesOf(stock, page);
  await pages.openPart('cities', north.id);
  const place = placeOf(here.shop.warehouse.name, here.venue.name, north.name);
  const inOneLine = `${here.shop.warehouse.name}, ${here.venue.name}, ${north.name}`;
  await expect.poll(async () => (await pages.card()).text).toContain(here.missing.item.name);
  const shortages = (await pages.card()).text;
  expect(shortages, 'the sum of this city').toMatch(shownRoubles(111));
  expect(shortages).toContain(inOneLine);
  await expect.poll(async () => (await pages.toDo()).text).toContain(here.dearer.name);
  expect((await pages.toDo()).text).toContain(inOneLine);
  for (const other of [there, common]) {
    for (const name of [other.missing.item.name, other.dearer.name, other.shop.warehouse.name]) await pages.expectNoText(literal(name));
  }
  await test.info().attach('a city', { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });

  await (await pages.linkTo(`/cities/${north.id}/shortages`)).click();
  await pages.expectAddress(`/cities/${north.id}/shortages`);
  await pages.expectHeading(literal(north.name));
  await pages.expectText(place);
  await expect(pages.checkbox(here.missing.item)).toBeVisible();
  for (const other of [there, common]) await expect(pages.checkbox(other.missing.item)).toHaveCount(0);
  await pages.linkTo(`/cities/${north.id}`);

  await openPage(page, `${stock.system.webUrl}cities/${north.id}`);
  await (await pages.linkTo(`/cities/${north.id}/price-rises`)).click();
  await pages.expectAddress(`/cities/${north.id}/price-rises`);
  await pages.expectHeading(literal(north.name));
  await pages.expectText(place);
  await expect(pages.checkbox(here.dearer)).toBeVisible();
  for (const other of [there, common]) await expect(pages.checkbox(other.dearer)).toHaveCount(0);
  await pages.linkTo(`/cities/${north.id}`);
});

test('a shortage reviewed from the list of a city is gone there and for the whole group, the others stay', async ({ page, founder, trade, stock }) => {
  const { north, here, there, common } = await twoCities(founder, trade);
  const pages = pagesOf(stock, page);
  await pages.openPart('cities', north.id, 'shortages');
  await pages.choose(WHO_REVIEWED, OLGA);
  await pages.checkbox(here.missing.item).check();
  await pages.mainButton.click();
  await expect(pages.checkbox(here.missing.item)).toHaveCount(0);
  await pages.expectAddress(`/cities/${north.id}/shortages`);
  expect(await here.missing.shelf.api.of(here.shop.warehouse)).toBeUndefined();
  for (const other of [there, common]) expect(await other.missing.shelf.api.of(other.shop.warehouse)).toBeDefined();
  await openPage(page, `${stock.system.webUrl}shortages`);
  await expect(pages.checkbox(there.missing.item)).toBeVisible();
  await expect(pages.checkbox(here.missing.item)).toHaveCount(0);
});

test('a city where nobody has counted says so, whatever the group has counted', async ({ page, founder, trade, stock }) => {
  const [city, brand] = [await founder.city(), await founder.brand()];
  await founder.venue({ cityId: city.id, brandIds: [brand.id] });
  await countOne(groupShop(trade), '100');
  const pages = pagesOf(stock, page);
  await pages.openPart('cities', city.id);
  await pages.expectText(NEVER_COUNTED_HERE);
  await pages.expectNoText(/₽/);
  await pages.openPart('brands', brand.id);
  await pages.expectText(NEVER_COUNTED_HERE);
  await expect(pages.main.getByRole('link', { name: ALL_GROUP })).toHaveAttribute('href', '/');
});

test('warehouses of one name in different cities can be told apart on both lists of the whole group', async ({ page, founder, trade, stock }) => {
  const { north, south, here, there, common } = await twoCities(founder, trade);
  const shared = ownName('Кухня');
  for (const { shop } of [here, there, common]) rename(trade, shop.warehouse, shared);
  const pages = pagesOf(stock, page);
  await pages.openShortages();
  for (const [city, { venue }] of [[north, here], [south, there]] as const) await pages.expectText(placeOf(shared, venue.name, city.name));
  await pages.openRises();
  for (const [city, { venue }] of [[north, here], [south, there]] as const) await pages.expectText(placeOf(shared, venue.name, city.name));
});
