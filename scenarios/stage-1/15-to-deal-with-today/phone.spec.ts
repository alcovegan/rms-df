import { randomUUID } from 'node:crypto';

import type { Page } from '@playwright/test';

import { shownFound } from '../../support/count-pages.js';
import { addCopyOfRow, query } from '../../support/database.js';
import { attachOutputOnFailure } from '../../support/fixtures.js';
import { dayAfter, take } from '../../support/kitchen-api.js';
import { NOT_FOR_PEOPLE, shownPercent, ZERO } from '../../support/morning-pages.js';
import { createGroup, minutesTo, startOwnSystem, tradeOf, Venue, waitPastMidnight } from '../../support/morning-system.js';
import { expectNotReloaded, markAsLoadedOnce } from '../../support/open-page.js';
import { PHONE_WIDTH } from '../../support/readability.js';
import type { Shop, TradeDish } from '../../support/sales-system.js';
import { shownDay } from '../../support/shifts-page.js';
import { WHO_REVIEWED } from '../../support/shortages-pages.js';
import { PAGE_UPDATE_TIMEOUT_MS } from '../../support/status-page.js';
import type { StockItem } from '../../support/stock-api.js';
import { WAREHOUSE } from '../../support/stock-pages.js';
import { OLGA, type StockSystem } from '../../support/stock-system.js';
import { START_TIMEOUT_MS } from '../../support/system.js';
import { BACK_WHEN_DEARER, GREW_DEARER, NO_RISES, NOTHING_TO_DO, PROMISES_TOO_MUCH, RISES_ADDRESS, RISES_DONE, shownExtraCost, shownMinus, shownNewPrice, TELL_WHOM, ToDealWithPages } from '../../support/to-deal-with-pages.js';
import { Desk, expect, strangeDish, test } from '../../support/to-deal-with-system.js';

/**
 * A morning of the owner with a phone: chicken has become dearer, milk is below zero by the books, and the till sells a dish
 * that RMS does not know. The scenarios go one after the other in a system of their own: only there the whole card belongs
 * to them.
 */
test.describe.configure({ mode: 'serial', timeout: 120_000 });
test.use({ viewport: { width: PHONE_WIDTH, height: 740 }, isMobile: true, hasTouch: true, timezoneId: 'Europe/Moscow' });

/** The till is asked every second, the page asks every few seconds, and the costs are calculated in between. */
const TO_PAGE_TIMEOUT_MS = PAGE_UPDATE_TIMEOUT_MS + 15_000;

interface Kitchen {
  readonly venue: Venue;
  readonly shop: Shop;
  readonly desk: Desk;
  readonly day: string;
  readonly chicken: StockItem;
  readonly milk: StockItem;
  readonly latte: TradeDish;
}
let own: StockSystem | undefined;
let kitchen: Kitchen | undefined;

test.beforeAll(async ({ checkout }) => {
  test.setTimeout(START_TIMEOUT_MS);
  await waitPastMidnight();
  own = await startOwnSystem(checkout);
});
test.afterEach(async ({}, testInfo) => {
  if (own) await attachOutputOnFailure(testInfo, own.system);
});
test.afterAll(() => own?.system.destroy());

function running(): StockSystem {
  if (!own) throw new Error('The system of this file has not been started');
  return own;
}
function opened(): Kitchen {
  if (!kitchen) throw new Error('The first scenario opens the kitchen');
  return kitchen;
}

const pagesOf = (page: Page) => new ToDealWithPages(page, running().system.webUrl);

async function keep(page: Page, name: string): Promise<void> {
  await test.info().attach(name, { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });
}

test('at first there is nothing to deal with, and the morning says so', async ({ page }) => {
  await createGroup(running());
  const venue = new Venue(tradeOf(running()), { name: 'Кафе на набережной' });
  const shop = venue.shop();
  const desk = new Desk(shop);
  const day = dayAfter(await desk.today(), -1);
  const [chicken, milk] = [await shop.goods(), await shop.goods('l')];
  const latte = await shop.dish([take(milk, '0.2')]);
  await shop.receive([[chicken, '10', '340']], minutesTo(shop, `${dayAfter(day, -5)}T10:00:00`));
  await shop.open([[milk, '1', '80']], minutesTo(shop, `${dayAfter(day, -5)}T10:00:00`));
  kitchen = { venue, shop, desk, day, chicken, milk, latte };

  const pages = pagesOf(page);
  await pages.openMorning();
  await pages.expectText(NOTHING_TO_DO);
  await pages.expectNoText(ZERO);
  await keep(page, 'nothing to deal with');
});

test('a dearer delivery appears on the open morning by itself, and the row opens the list', async ({ page }) => {
  const { shop, desk, chicken, day } = opened();
  const pages = pagesOf(page);
  await pages.openMorning();
  await pages.expectText(NOTHING_TO_DO);
  await markAsLoadedOnce(page);
  await shop.receive([[chicken, '38', '386']], minutesTo(shop, `${day}T09:00:00`));

  await expect(pages.row(chicken.name)).toBeVisible({ timeout: PAGE_UPDATE_TIMEOUT_MS });
  await expectNotReloaded(page);
  await pages.expectNoText(NOTHING_TO_DO);
  const row = await pages.rowText(chicken.name);
  for (const wanted of [GREW_DEARER, shownPercent('13.5'), shownNewPrice('340', '386'), shownExtraCost('1748')]) expect.soft(row).toMatch(wanted);
  await keep(page, 'chicken has become dearer');
  await pages.row(chicken.name).tap();
  await expect(page).toHaveURL(`${running().system.webUrl}${RISES_ADDRESS}`);
  await pages.waitForBlock([new RegExp(chicken.name), shownNewPrice('340', '386'), shownPercent('13.5'), shownFound('1748'), shownDay(day)]);
  await keep(page, 'the list');
  await desk.check('and so does the API');
});

test('the owner marks it, it is gone from the list and the morning, and the journal tells it', async ({ page }) => {
  const { chicken, desk, shop } = opened();
  const { priceRises } = await desk.shown();
  const pages = pagesOf(page);
  await pages.openRises();
  await pages.choose(WHO_REVIEWED, OLGA);
  await pages.tapOn(chicken, chicken.name);
  await pages.expectChoice(1, '1748.00');
  await pages.mainButton.tap();
  await pages.expectText(RISES_DONE);
  await expect(pages.checkbox(chicken)).toHaveCount(0);
  await pages.expectText(NO_RISES);
  await pages.expectText(BACK_WHEN_DEARER);
  await pages.expectNoText(PROMISES_TOO_MUCH);
  desk.rememberReview(priceRises);
  await desk.expectNothing('reviewed');
  await keep(page, 'reviewed');

  await page.getByRole('banner').getByRole('link', { name: 'Утро', exact: true }).tap();
  await pages.expectText(NOTHING_TO_DO);
  await pages.goTo('journal');
  const entry = await pages.waitForBlock([new RegExp(OLGA), new RegExp(chicken.name), new RegExp(shop.warehouse.name), /340(,00)? ₽.{0,20}386(,00)? ₽/, shownFound('1748'), /\d{1,2}:\d{2}/]);
  expect(entry.text).not.toMatch(NOT_FOR_PEOPLE);
  await keep(page, 'the journal');
});

test('milk goes below zero: the row opens the stock with this warehouse, and the forgotten receipt takes the row away', async ({ page }) => {
  const { venue, shop, desk, day, milk, latte } = opened();
  const pages = pagesOf(page);
  // The phone remembers another warehouse, and the first one of the list is another one too.
  addCopyOfRow(running().container, 'rms.warehouses', { id: randomUUID(), name: 'Амбар' });
  const other = (await running().api.warehouses()).findLast(({ id, name }) => id !== shop.warehouse.id && name !== 'Амбар');
  await pages.open('stock');
  await pages.choose(WAREHOUSE, other?.name ?? '');
  await venue.sell(shop, venue.dayShift(shop, day, [shop.receipt(minutesTo(shop, `${day}T13:00:00`), shop.line(latte, '22'))]));

  await pages.openMorning();
  expect(await pages.rowText(milk.name)).toMatch(shownMinus('3.4', 'l'));
  await keep(page, 'milk is below zero');
  await pages.row(milk.name).tap();
  await expect(pages.heading('stock')).toBeVisible();
  await expect(page).toHaveURL(({ pathname }) => pathname === '/stock');
  await pages.waitForBlock([new RegExp(milk.name), shownMinus('3.4', 'l')]);
  expect(await pages.chosen(WAREHOUSE)).toContain(shop.warehouse.name);
  await desk.check('below zero');

  await page.getByRole('banner').getByRole('link', { name: 'Утро', exact: true }).tap();
  await expect(pages.row(milk.name)).toBeVisible();
  await markAsLoadedOnce(page);
  await shop.receive([[milk, '10', '80']], minutesTo(shop, `${day}T08:00:00`));
  await pages.expectText(NOTHING_TO_DO, PAGE_UPDATE_TIMEOUT_MS);
  await expectNotReloaded(page);
  await desk.expectNothing('the receipt was forgotten');
});

test('a dish that RMS does not know: the row opens the day of the venue, and goes as soon as the dish is matched', async ({ page }) => {
  const { venue, shop, desk, day, latte } = opened();
  const tomYum = strangeDish('Том-ям');
  const earlier = dayAfter(day, -2);
  await venue.sell(shop, venue.dayShift(shop, earlier, [shop.receipt(minutesTo(shop, `${earlier}T19:00:00`), { dishCode: tomYum.code, dishName: tomYum.name, quantity: '14', sum: '6860' })]));
  const pages = pagesOf(page);
  await pages.openMorning();
  const row = await pages.rowText(tomYum.name);
  expect.soft(row).toMatch(shownFound('6860'));
  expect.soft(row).toMatch(/(?<!\d)14 порций/);
  expect.soft(row, 'what to do, and with which code').toMatch(TELL_WHOM);
  expect.soft(row).toMatch(new RegExp(`код ${tomYum.code}`, 'i'));
  await keep(page, 'an unknown dish');
  await pages.row(tomYum.name).tap();
  await expect(page, 'the day of the last such sale').toHaveURL(`${running().system.webUrl}venues/${venue.id}/${earlier}`);
  await pages.expectHeading(new RegExp(venue.name));
  await pages.expectText(new RegExp(tomYum.name));

  await page.getByRole('banner').getByRole('link', { name: 'Утро', exact: true }).tap();
  await expect(pages.row(tomYum.name)).toBeVisible();
  desk.match(tomYum, latte);
  await pages.expectText(NOTHING_TO_DO, TO_PAGE_TIMEOUT_MS);
  await desk.expectNothing('matched');
});

test('all three kinds together, the dish of a till without a venue among them: money first, and each row by itself', async ({ page }) => {
  const { venue, shop, desk, day, chicken, milk, latte } = opened();
  const fair = new Desk(new Venue(venue.trade, { name: 'Ярмарка' }).shop());
  query(running().container, `update rms.warehouses set venue_id = null where id = '${fair.shop.warehouse.id}'`);
  const pancake = strangeDish('Блин');
  await fair.shop.put(fair.shop.shift([fair.shop.receipt(60, { dishCode: pancake.code, dishName: pancake.name, quantity: '3', sum: '450' })]));
  // 6.6 litres are left. The next chicken is compared with the 386 that the owner has reviewed.
  await shop.put(venue.dayShift(shop, dayAfter(day, -1), [shop.receipt(minutesTo(shop, `${dayAfter(day, -1)}T13:00:00`), shop.line(latte, '40'))]));
  await venue.trade.till.put(...shop.tillShifts, ...fair.shop.tillShifts);
  await venue.settle(shop);
  await fair.shop.costsOf(fair.shop.tillShifts[0]?.number ?? 0);
  await shop.receive([[chicken, '10', '430']], 1);
  await desk.check('chicken and milk');
  await fair.check('the pancake');

  const pages = pagesOf(page);
  await pages.openMorning();
  await expect(pages.row(pancake.name)).toBeVisible();
  expect(await pages.orderOf([milk.name, pancake.name, chicken.name]), '450, 440, and without money').toEqual([pancake.name, chicken.name, milk.name]);
  expect(await pages.rowText(chicken.name), 'not compared with 340 any more').toMatch(shownNewPrice('386', '430'));
  await pages.expectNoText(NOTHING_TO_DO);
  await keep(page, 'all three kinds');
  await pages.row(pancake.name).tap();
  await expect(page).toHaveURL(`${running().system.webUrl}shifts`);
});
