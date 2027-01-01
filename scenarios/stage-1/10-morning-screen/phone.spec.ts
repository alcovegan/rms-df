import type { Page } from '@playwright/test';

import { CALCULATING, PARTIAL, shownFoodCost, shownOwnCost, shownSum } from '../../support/sales-pages.js';
import { attachOutputOnFailure } from '../../support/fixtures.js';
import { dayAfter } from '../../support/kitchen-api.js';
import { SAUCE } from '../../support/kitchen-system.js';
import { MorningApi } from '../../support/morning-api.js';
import { CHANGE_TARGET, DEARER, LOOK, MorningPages, NOT_FOR_PEOPLE, NOT_KNOWN_HERE, OVERSPENT, SAVED, SET_TARGET, shownDeviation, shownFormula, shownKopecks, shownPercent, shownTarget, ZERO } from '../../support/morning-pages.js';
import { createGroup, expect, minutesTo, startOwnSystem, tenPortions, test, tradeOf, Venue, waitPastMidnight } from '../../support/morning-system.js';
import { expectNotReloaded, markAsLoadedOnce } from '../../support/open-page.js';
import { PHONE_WIDTH } from '../../support/readability.js';
import { CAESAR, type Shop, type TradeDish } from '../../support/sales-system.js';
import { keepGuest } from '../../support/sessions.js';
import { shownDay, wholeNumber } from '../../support/shifts-page.js';
import { ADVICE, PAGE_UPDATE_TIMEOUT_MS } from '../../support/status-page.js';
import { HEADINGS, shownAverage, shownQuantity, WHO } from '../../support/stock-pages.js';
import { ANNA, CHICKEN, OLGA, type StockSystem } from '../../support/stock-system.js';
import { START_TIMEOUT_MS } from '../../support/system.js';

/**
 * S5 the way the owner goes it with a phone, from an empty system to the receipt that has made the chicken dearer. The
 * scenarios go one after the other in a system of their own: only there one venue is the whole group.
 */
test.describe.configure({ mode: 'serial', timeout: 120_000 });
test.use({ viewport: { width: PHONE_WIDTH, height: 740 }, isMobile: true, hasTouch: true, timezoneId: 'Europe/Moscow' });

const PIZZA = 'Пицца на Речной';
/** The till is asked every second, the page asks every few seconds, and the costs are calculated in between. */
const TO_PAGE_TIMEOUT_MS = PAGE_UPDATE_TIMEOUT_MS + 15_000;

let own: StockSystem | undefined;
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

const pagesOf = (page: Page) => new MorningPages(page, running().system.webUrl);
const yesterday = async () => (await new MorningApi(running().api).morning()).day;

async function keep(page: Page, name: string): Promise<void> {
  await test.info().attach(name, { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });
}

interface Pizza {
  readonly venue: Venue;
  readonly shop: Shop;
  readonly delivery: string;
}
let pizza: Pizza | undefined;

function sold(): Pizza {
  if (!pizza) throw new Error('S3 comes first');
  return pizza;
}

/** S1 to S3 with the chicken, the sauce and the Caesar of group M in a warehouse of the pizza venue. */
async function sellCaesarOfGroup(day: string): Promise<Pizza> {
  const stock = running();
  const trade = tradeOf(stock);
  const found = (await new MorningApi(stock.api).morning()).venues.find(({ name }) => name === PIZZA);
  const caesar = (await trade.api.dishes()).dishes.find(({ name }) => name === CAESAR.name);
  if (!found || !caesar?.recipes[0] || caesar.price === null) throw new Error('Group M has a pizza venue and a Caesar');
  const venue = new Venue(trade, { existing: found });
  const shop = venue.shop();
  const [chicken, sauce] = [await stock.item(CHICKEN), await stock.item(SAUCE)];
  const dish: TradeDish = { id: caesar.id, ...CAESAR, price: caesar.price };
  shop.knows([dish], [{ ...chicken, kind: 'goods' }, { ...sauce, kind: 'preparation' }], [{ ...caesar.recipes[0], dishId: caesar.id }]);
  await shop.open([[chicken, '5', '340'], [sauce, '2', '300']], minutesTo(shop, `${dayAfter(day, -40)}T10:00:00`));
  const delivery = await shop.receive([[chicken, '9.5', '360']], minutesTo(shop, `${dayAfter(day, -1)}T14:05:00`));
  await venue.sell(shop, venue.dayShift(shop, day, tenPortions(shop, day, dish)));
  return { venue, shop, delivery };
}

test('the bare address of an empty system says how to begin, and shows the venues as soon as they are there', async ({ page }) => {
  const pages = pagesOf(page);
  await pages.openMorning();
  await pages.expectText(/pnpm group:create M/);
  // The page stays open and signed in while the group is made.
  keepGuest(running().system.project);
  expect(await pages.text()).toMatch(ADVICE);
  await pages.expectNoText(ZERO);
  await markAsLoadedOnce(page);

  await createGroup(running());

  await pages.expectText(new RegExp(PIZZA), TO_PAGE_TIMEOUT_MS);
  await pages.expectNoText(/group:create/);
  await expectNotReloaded(page);
  await pages.expectHeading(/вчера/i);
  await pages.expectHeading(shownDay(await yesterday()));
  await pages.expectNoText(ZERO);
  await keep(page, 'no shift yet');
});

test('S3 appears on the open page by itself: revenue and food cost, and what is missing is the target', async ({ page }) => {
  const day = await yesterday();
  const pages = pagesOf(page);
  await pages.openMorning();
  await pages.expectText(new RegExp(PIZZA));
  await markAsLoadedOnce(page);

  pizza = await sellCaesarOfGroup(day);

  await pages.waitForBlock([/выручка/i, shownSum('4500')], TO_PAGE_TIMEOUT_MS);
  await pages.expectText(shownFoodCost('13.8'));
  await pages.expectNoText(CALCULATING);
  await pages.expectNoText(PARTIAL);
  await pages.expectText(SET_TARGET);
  await pages.expectNoText(OVERSPENT);
  await pages.expectNoText(SAVED);
  await expectNotReloaded(page);
  await keep(page, 'without a target');
});

test('S5: the owner sets 13 % and sees at once that yesterday has cost 34.66 more, and why', async ({ page }) => {
  const { venue } = sold();
  const day = await yesterday();
  const pages = pagesOf(page);
  await pages.openMorning();
  await pages.action(SET_TARGET).first().tap();
  await expect(page).toHaveURL(`${running().system.webUrl}venues/${venue.id}/plan`);
  await pages.expectText(new RegExp(PIZZA));
  expect(await pages.text(), 'since when it holds').toMatch(/вчера/i);

  await pages.choose(WHO, OLGA);
  await pages.target.fill('13');
  await pages.mainButton.tap();

  await expect(page).toHaveURL(running().system.webUrl);
  await pages.waitForBlock([OVERSPENT, shownKopecks('34.6551724138')], PAGE_UPDATE_TIMEOUT_MS);
  await pages.waitForBlock([DEARER, new RegExp(`${CHICKEN}[^.]{0,30}19,66 ₽`)]);
  await pages.waitForBlock([/фудкост/i, shownFoodCost('13.8'), shownTarget('13'), shownDeviation('0.8')]);
  await pages.waitForBlock([/выручка/i, shownSum('4500'), /10 чеков/, /средний чек[^\d]{0,5}450 ₽/i]);
  await pages.expectNoText(SET_TARGET);
  await pages.expectNoText(NOT_KNOWN_HERE);
  await pages.expectNoText(NOT_FOR_PEOPLE);
  await keep(page, 'S5');
  venue.remembersPlan('13', day);
  await venue.check('S5');
});

test('the figure opens to ten sales and to the receipt of S1', async ({ page }) => {
  const { venue, shop } = sold();
  const day = await yesterday();
  const pages = pagesOf(page);
  await pages.openMorning();
  await pages.action(LOOK).first().tap();
  await expect(page).toHaveURL(`${running().system.webUrl}venues/${venue.id}/${day}`);
  await pages.expectHeading(new RegExp(PIZZA));
  await pages.expectText(shownDay(day));

  await test.step('one sentence tells how the overspend is calculated', async () => {
    await pages.expectText(shownFormula('619.655', '13', '4500', '34.655'));
  });

  await test.step('the dish and its ten sales', async () => {
    await pages.waitForBlock([/Салат «Цезарь»/, wholeNumber(10), shownSum('4500'), shownOwnCost('619.66'), shownFoodCost('13.8'), shownKopecks('34.655')]);
    await pages.reveal(/10:15.*|19:15.*/);
    const text = await pages.text();
    for (let hour = 10; hour < 20; hour += 1) expect.soft(text, `the sale at ${hour}:15`).toMatch(new RegExp(`(?<!\\d)${hour}:15`));
    await pages.waitForBlock([/19:15/, shownSum('450'), shownOwnCost('61.97')]);
  });

  await test.step('the chicken and the documents that have brought it', async () => {
    const item = await pages.waitForBlock([/Куриное филе/, shownQuantity('1.5'), shownOwnCost('529.66'), shownAverage('353.10')]);
    expect(item.text).not.toMatch(NOT_FOR_PEOPLE);
    await pages.reveal(shownQuantity('9.5'));
    const receipt = await pages.waitForBlock([/при[её]мка/i, shownDay(dayAfter(day, -1)), /14:05/, new RegExp(ANNA), shownQuantity('9.5'), /(?<![\d,])360 ₽/]);
    expect(receipt.text, 'the receipt alone').not.toMatch(/340 ₽/);
    await pages.waitForBlock([/начальный остаток/i, shownQuantity('5'), /(?<![\d,])340 ₽/]);
    await keep(page, 'the day of the venue');
  });

  await test.step('and the shift itself', async () => {
    const number = shop.tillShifts[0]?.number ?? 0;
    const [shift] = (await venue.api.venueDay(venue.id, day)).shifts;
    await pages.waitForBlock([/смен/i, wholeNumber(number)]);
    await pages.shiftLink(shift?.id ?? '').tap();
    await expect(pages.shiftHeading(number)).toBeVisible();
    await page.goBack();
    await pages.expectHeading(new RegExp(PIZZA));
  });
});

test('S22 on the open page: a corrected price changes the morning without loading it again', async ({ page }) => {
  const { venue, shop, delivery } = sold();
  const pages = pagesOf(page);
  await pages.openMorning();
  await pages.expectText(shownKopecks('34.655'));
  await markAsLoadedOnce(page);

  await shop.correct('goods_receipt', delivery, { 1: '300' });

  // (1700 + 2850) / 14.5 x 1.5 + 90 = 560.69, and 585 were planned.
  await pages.expectText(SAVED, TO_PAGE_TIMEOUT_MS);
  await pages.expectText(new RegExp(`меньше плана на[^\\d]{0,5}${shownKopecks('24.3103').source}`, 'i'));
  await pages.waitForBlock([/фудкост/i, shownFoodCost('12.5'), shownDeviation('-0.5')]);
  await pages.expectNoText(OVERSPENT);
  await pages.expectNoText(DEARER);
  await expectNotReloaded(page);
  await keep(page, 'less than planned');
  await venue.check('S22');
  await shop.correct('goods_receipt', delivery, { 1: '360' });
  await pages.expectText(OVERSPENT, TO_PAGE_TIMEOUT_MS);
});

test('the target can be changed from the page of the day, and the journal tells both of them', async ({ page }) => {
  const { venue } = sold();
  const day = await yesterday();
  const pages = pagesOf(page);
  await pages.openVenueDay(venue.id, day);
  await pages.action(CHANGE_TARGET).first().tap();
  await expect(page).toHaveURL(`${running().system.webUrl}venues/${venue.id}/plan`);
  await pages.expectText(shownPercent('13'));
  await pages.choose(WHO, OLGA);
  await pages.target.fill('14,5');
  await pages.mainButton.tap();

  await expect(page).toHaveURL(running().system.webUrl);
  await pages.expectText(SAVED, PAGE_UPDATE_TIMEOUT_MS);
  await pages.expectText(shownTarget('14.5'));
  venue.remembersPlan('14.5', day);
  await venue.check('at 14.5 %');

  await pages.goTo('journal');
  const second = await pages.waitForBlock([/план фудкоста[^\d]{0,3}14,5 ?%/i, /было[^\d]{0,5}13 ?%/i, new RegExp(PIZZA), new RegExp(OLGA), /\d{1,2}:\d{2}/]);
  expect(second.text).not.toMatch(NOT_FOR_PEOPLE);
  const first = await pages.waitForBlock([/план фудкоста[^\d]{0,3}13 ?%/i, new RegExp(PIZZA), new RegExp(OLGA)]);
  expect(first.text, 'there was none before').not.toMatch(/было[^\d]{0,5}\d/i);
  await keep(page, 'the journal');
  await expect(page.getByRole('link', { name: HEADINGS.stock, exact: true })).toBeVisible();
});
