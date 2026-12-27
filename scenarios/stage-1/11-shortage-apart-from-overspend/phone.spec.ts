import type { Page } from '@playwright/test';

import { shownFound, shownShortage } from '../../support/count-pages.js';
import { attachOutputOnFailure } from '../../support/fixtures.js';
import { dayAfter } from '../../support/kitchen-api.js';
import { MorningApi } from '../../support/morning-api.js';
import { NOT_FOR_PEOPLE, OVERSPENT, shownDeviation, shownKopecks, ZERO } from '../../support/morning-pages.js';
import { type CaesarOfVenue, createGroup, minutesTo, sellCaesar, startOwnSystem, tradeOf, Venue, waitPastMidnight } from '../../support/morning-system.js';
import { expectNotReloaded, markAsLoadedOnce } from '../../support/open-page.js';
import { PageLine } from '../../support/page-line.js';
import { PHONE_WIDTH } from '../../support/readability.js';
import { shownFoodCost } from '../../support/sales-pages.js';
import { shownDay } from '../../support/shifts-page.js';
import { ALL_REVIEWED, NEVER_COUNTED, NO_SHORTAGES, NOT_IN_OVERSPEND, NOTHING_LEFT, REASONS, sentencesOfBoth, SHORTAGES_ADDRESS, ShortagesPages, shownChosen, shownMissing, shownReviewedBefore, WHO_REVIEWED } from '../../support/shortages-pages.js';
import { expect, Shelf, test } from '../../support/shortages-system.js';
import { PAGE_UPDATE_TIMEOUT_MS } from '../../support/status-page.js';
import type { CountBody } from '../../support/stock-counts-api.js';
import { shownQuantity } from '../../support/stock-pages.js';
import { ANNA, OLGA, type StockSystem } from '../../support/stock-system.js';
import { START_TIMEOUT_MS } from '../../support/system.js';

/**
 * S59 the way people go it with a phone: the manager counts the chicken, the owner sees both losses in the morning and says
 * that the shortage is dealt with. The scenarios go one after the other in a system of their own.
 */
test.describe.configure({ mode: 'serial', timeout: 120_000 });
test.use({ viewport: { width: PHONE_WIDTH, height: 640 }, isMobile: true, hasTouch: true, timezoneId: 'Europe/Moscow' });

const PIZZA = 'Пицца на Речной';
/** 34.655… + 282.4827… */
const BOTH_ADDED = /317,1[34]/;

let own: StockSystem | undefined;
let caesar: (CaesarOfVenue & { readonly venue: Venue; readonly shelf: Shelf; readonly day: string }) | undefined;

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
function sold() {
  if (!caesar) throw new Error('S5 comes first');
  return caesar;
}

const pagesOf = (page: Page) => new ShortagesPages(page, running().system.webUrl);

async function keep(page: Page, name: string): Promise<void> {
  await test.info().attach(name, { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });
}

/** What the morning says about the dishes, word for word. */
async function aboutDishes(pages: ShortagesPages): Promise<string> {
  await pages.expectText(OVERSPENT);
  await pages.waitForBlock([/фудкост/i, shownFoodCost('13.8'), shownDeviation('0.8')]);
  return pages.brightText();
}

test('after S5 nobody has counted yet: the morning says so and leads to the count', async ({ page }) => {
  await createGroup(running());
  const trade = tradeOf(running());
  const { day, venues } = await new MorningApi(running().api).morning();
  const venue = new Venue(trade, { existing: venues.find(({ name }) => name === PIZZA) ?? { id: '', name: '' } });
  const sale = await sellCaesar(venue, day, { openedAt: `${dayAfter(day, -40)}T10:00:00` });
  await venue.plan('13');
  caesar = { ...sale, venue, shelf: new Shelf(sale.shop), day };

  const pages = pagesOf(page);
  await pages.openMorning();
  expect(await aboutDishes(pages)).toMatch(shownKopecks('34.655'));
  await pages.expectText(NEVER_COUNTED);
  await pages.expectNoText(ZERO);
  await keep(page, 'nobody has counted');
  await pages.wayToCount.tap();
  await expect(pages.countHeading).toBeVisible();
});

test('S59: 12.2 kg are counted instead of 13, and the open morning shows the shortage beside the same overspend', async ({ page, context }) => {
  const { chicken, shop, shelf, day, venue } = sold();
  const morning = pagesOf(page);
  await morning.openMorning();
  const before = await aboutDishes(morning);
  await markAsLoadedOnce(page);

  await test.step('the manager counts on another phone', async () => {
    const other = await context.newPage();
    const line = new PageLine(other);
    await line.connect();
    const pages = pagesOf(other);
    await pages.openCount();
    await pages.begin(ANNA, shop.warehouse, chicken);
    await pages.field(chicken).fill('12,2');
    await pages.mainButton.or(pages.main.getByRole('button', { name: /^записать$/i })).first().tap();
    await pages.expectText(shownShortage('0.8', '282.48'));
    shelf.remember(line.sent[0]?.body as unknown as CountBody, await running().user(ANNA));
    await line.disconnect();
    await other.close();
  });

  await morning.expectText(shownFound('282.48'), PAGE_UPDATE_TIMEOUT_MS + 5_000);
  await expectNotReloaded(page);
  const { text } = await morning.card();
  for (const wanted of [new RegExp(chicken.name), shownQuantity('0.8'), new RegExp(shop.warehouse.name), NOT_IN_OVERSPEND, /с начала уч[её]та/i, shownDay(dayAfter(day, -40))]) expect.soft(text).toMatch(wanted);
  expect(await aboutDishes(morning), 'word for word as before').toBe(before);
  const whole = await morning.everything();
  expect(whole).not.toMatch(BOTH_ADDED);
  expect(whole).not.toMatch(REASONS);
  expect(sentencesOfBoth(whole, shownKopecks('34.655'), shownFound('282.48'))).toEqual([]);
  await keep(page, 'both losses');
  await shelf.check('S59');
  await venue.check('and S5 as it was');

  await test.step('the page of the venue says nothing about it', async () => {
    await morning.openVenueDay(venue.id, day);
    await morning.expectText(shownKopecks('34.655'));
    await morning.expectNoText(/недостач|282,48/i);
  });
});

test('the owner looks at it, opens the count, and says that it is dealt with', async ({ page }) => {
  const { chicken, shelf } = sold();
  const pages = pagesOf(page);
  await pages.openMorning();
  const before = await aboutDishes(pages);
  await pages.wayToShortages.tap();
  await expect(page).toHaveURL(`${running().system.webUrl}${SHORTAGES_ADDRESS}`);
  await pages.waitForBlock([new RegExp(chicken.name), shownMissing('0.8'), shownFound('282.48'), new RegExp(ANNA), /с начала уч[её]та/i]);
  await pages.expectNoText(BOTH_ADDED);
  await pages.expectNoText(REASONS);

  const open = shelf.openOf(chicken);
  await pages.resultLink(open.countId).tap();
  await pages.expectText(shownShortage('0.8', '282.48'));
  await page.goBack();

  await pages.choose(WHO_REVIEWED, OLGA);
  await pages.tapOn(chicken, chicken.name);
  await pages.expectText(shownChosen(1, '282.48'));
  await keep(page, 'chosen');
  await pages.mainButton.tap();

  await pages.expectText(ALL_REVIEWED);
  await expect(pages.checkbox(chicken)).toHaveCount(0);
  await keep(page, 'all reviewed');
  shelf.rememberReview([open], OLGA);
  await shelf.expectNothing('reviewed');

  await test.step('the morning', async () => {
    await page.getByRole('banner').getByRole('link', { name: 'Утро', exact: true }).tap();
    await pages.waitForBlock([NO_SHORTAGES, /последний раз считали/i]);
    expect(await aboutDishes(pages), 'the overspend is still what it was').toBe(before);
    await pages.expectNoText(ZERO);
    await keep(page, 'the morning after it');
  });

  await test.step('the journal', async () => {
    await pages.goTo('journal');
    const entry = await pages.waitForBlock([/разобрали недостач/i, new RegExp(OLGA), new RegExp(chicken.name), shownQuantity('0.8'), shownFound('282.48'), /\d{1,2}:\d{2}/]);
    expect(entry.text).not.toMatch(NOT_FOR_PEOPLE);
    await keep(page, 'the journal');
  });
});

test('a delivery of before the count is recorded late: the open page brings the shortage back and says what it was', async ({ page }) => {
  const { chicken, shop, shelf, day } = sold();
  const pages = pagesOf(page);
  await pages.openShortages();
  await pages.expectText(NOTHING_LEFT);
  await markAsLoadedOnce(page);
  await shop.receive([[chicken, '1', '360']], minutesTo(shop, `${day}T23:45:00`));

  await pages.waitForBlock([new RegExp(chicken.name), shownMissing('1.8'), shownReviewedBefore('0.8')], PAGE_UPDATE_TIMEOUT_MS + 5_000);
  await expectNotReloaded(page);
  await shelf.check('open again');
  await keep(page, 'open again');
});

test('the next count: the period begins at the one before it', async ({ page }) => {
  const { chicken, shelf, shop, day } = sold();
  await shelf.review();
  // Two counts that nobody has reviewed yet, long ago and of another item, tell the period in words.
  const oil = await shop.goods('l');
  await shop.open([[oil, '10', '100']], minutesTo(shop, `${dayAfter(day, -30)}T10:00:00`));
  await shelf.count([[oil, '10']], minutesTo(shop, `${dayAfter(day, -20)}T10:00:00`));
  await shelf.count([[oil, '9.5']], minutesTo(shop, `${dayAfter(day, -6)}T10:00:00`));
  const pages = pagesOf(page);
  await pages.openMorning();
  await pages.expectText(shownFound('50'));
  const { text } = await pages.card();
  const [from, to] = [dayAfter(day, -20), dayAfter(day, -6)].map((one) => String(Number(one.slice(8))));
  expect(text, 'from the last count to this one').toMatch(new RegExp(`с ${from}( [а-я]+)?( \\d{4})? по ${to} [а-я]+`));
  expect(text).not.toMatch(new RegExp(chicken.name));
  await shelf.check('half a litre of oil');
});
