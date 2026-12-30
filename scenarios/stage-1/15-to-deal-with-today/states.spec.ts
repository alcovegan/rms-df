import type { Page } from '@playwright/test';

import { DATABASE_DOWN, LOADING, SERVER_SILENT } from '../../support/app-page.js';
import { shownFound } from '../../support/count-pages.js';
import { NOT_FOR_PEOPLE, OVERSPENT, shownPercent, ZERO } from '../../support/morning-pages.js';
import type { PageLine } from '../../support/page-line.js';
import { DAY, DEAR, DEAR_ID, morningOfOne, NO_SHIFT, NOTHING_TO_DEAL_WITH, THRIFTY, THRIFTY_ID } from '../../support/prepared-morning.js';
import { ANNA, COMMON_WAREHOUSE, NEVER_COUNTED, NOTHING_OPEN, OF_S59, OLGA, PIZZA_VENUE, PIZZA_WAREHOUSE, SUSHI_VENUE, SUSHI_WAREHOUSE } from '../../support/prepared-shortages.js';
import * as prepared from '../../support/prepared-to-deal-with.js';
import { findSmallButtons, measureTextContrast, measureWidth, MIN_BUTTON_SIZE, MIN_CONTRAST, PHONE_WIDTH } from '../../support/readability.js';
import { MOST_AT_ONCE, WHO_REVIEWED } from '../../support/shortages-pages.js';
import { ADVICE, PAGE_UPDATE_TIMEOUT_MS } from '../../support/status-page.js';
import type { StockSystem } from '../../support/stock-system.js';
import { expect, test } from '../../support/to-deal-with-system.js';
import {
  ABOUT_SHORTAGES,
  BELOW_ZERO_BY_BOOKS,
  BLAMED,
  CORRECT_IT_FIRST,
  COST_NOT_COUNTED,
  DEARER_DELIVERIES,
  FORGOTTEN_COOKING,
  FORGOTTEN_RECEIPT,
  FROM_NOW_ON,
  GREW_DEARER,
  IN_28_DAYS,
  NO_RISES,
  NOTHING_AT_ALL,
  NOTHING_ELSE,
  NOTHING_TO_DO,
  PROBABLY,
  PROMISES_TOO_MUCH,
  RISES_ADDRESS,
  RMS_DOES_NOT_KNOW,
  SEE_AGAIN,
  SHOW_MORE,
  shownExtraCost,
  shownMinus,
  shownNewPrice,
  shownRest,
  TELL_WHOM,
  TO_DO_FAILS,
  ToDealWithPages,
} from '../../support/to-deal-with-pages.js';

/** Every state of the card and of the page of the dearer goods (S50), what they say and what they never say, and how they look (S51). */
test.describe.configure({ mode: 'default', timeout: 60_000 });
test.use({ timezoneId: 'Europe/Moscow' });

const { CHEAP_SPICE, DEARER_CHICKEN, DEARER_EGGS, DEARER_NAPKINS, DEARER_OIL, EIGHT, ENDLESS, FARM, FIVE_DISHES, FOUR_RISES, FULL, LARGE, MILK_BELOW, NAMELESS_CODE, ONE_DISH, SAFFRON_BELOW, SAUCE_BELOW, TOM_YUM, toDealWith, TOO_MANY, TWO_DISHES, WITHOUT_VENUE } = prepared;
const TO_DEAL_WITH = '/api/to-deal-with';
const COLOR_SCHEMES = ['light', 'dark'] as const;
/** The rows of `EIGHT` by words that only they have, the largest money first. */
const IN_ORDER = [TOM_YUM, DEARER_CHICKEN.name, 'Плов', DEARER_OIL.name, 'Морс облепиховый', DEARER_NAPKINS.name, MILK_BELOW.name, SAUCE_BELOW.name];
const SHOWN_AT_FIRST = 5;
const CORRECT_THE_PRICE_IN_ROW = /исправить цену/i;
const LESS_THAN_KOPECK = /дороже меньше чем на копейку/i;

const name = (text: string) => new RegExp(text.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`));

async function pagesOf(stock: StockSystem, page: Page): Promise<ToDealWithPages> {
  const pages = new ToDealWithPages(page, stock.system.webUrl);
  await pages.liveAt();
  return pages;
}

async function openMorning(page: Page, pageLine: PageLine, stock: StockSystem, answer: object, others: Readonly<Record<string, unknown>> = {}): Promise<ToDealWithPages> {
  pageLine.answerWith({ ...FULL, ...others, [TO_DEAL_WITH]: answer });
  const pages = await pagesOf(stock, page);
  await pages.openMorning();
  return pages;
}

async function openList(page: Page, pageLine: PageLine, stock: StockSystem, answer: object = FOUR_RISES): Promise<ToDealWithPages> {
  pageLine.answerWith({ ...FULL, [TO_DEAL_WITH]: answer });
  const pages = await pagesOf(stock, page);
  await pages.openRises();
  return pages;
}

/** Breaks or changes only one question. A route that comes later is asked first. */
async function onlyOne(page: Page, path: string, trouble: 'database down' | 'server silent' | 'something else' | 'never'): Promise<() => Promise<void>> {
  const pattern = `**${path}`;
  await page.route(pattern, async (route) => {
    if (trouble === 'database down') return route.fulfill({ status: 503, json: { error: 'database_unavailable' } });
    if (trouble === 'server silent') return route.abort('connectionrefused');
    if (trouble === 'something else') return route.fulfill({ json: { priceRises: 'нет' } });
    // Nobody answers at all.
  });
  return () => page.unroute(pattern);
}

test.describe('the card «Разобрать сегодня» on the morning screen', () => {
  test('goods have become dearer: by how much, from which price to which, what the deliveries have cost more, and the way to the list', async ({ page, pageLine, stock }) => {
    const pages = await openMorning(page, pageLine, stock, toDealWith({ priceRises: [DEARER_CHICKEN, DEARER_EGGS, DEARER_OIL] }));
    const chicken = await pages.rowText(DEARER_CHICKEN.name);
    for (const wanted of [GREW_DEARER, shownPercent('13.5'), shownNewPrice('340', '386'), shownExtraCost('1748'), new RegExp(`${PIZZA_WAREHOUSE}|${PIZZA_VENUE}`)]) expect.soft(chicken).toMatch(wanted);
    expect(chicken).not.toMatch(name(DEARER_EGGS.name));
    expect.soft(await pages.rowText(DEARER_EGGS.name), 'a price with kopecks, for a piece').toMatch(shownNewPrice('10', '12.35', 'piece'));
    expect.soft(await pages.rowText(DEARER_OIL.name), 'for a litre').toMatch(shownNewPrice('612.5', '775', 'l'));
    const { text } = await pages.toDo();
    expect(text).not.toMatch(BLAMED);
    expect(text).not.toMatch(NOT_FOR_PEOPLE);
    await pages.row(DEARER_CHICKEN.name).click();
    await expect(page).toHaveURL(`${stock.system.webUrl}${RISES_ADDRESS}`);
    await expect(pages.risesHeading).toBeVisible();
  });

  test('below zero: how much is missing by the books, where, and what was probably forgotten, without any money', async ({ page, pageLine, stock }) => {
    const pages = await openMorning(page, pageLine, stock, toDealWith({ belowZero: [MILK_BELOW, SAUCE_BELOW, SAFFRON_BELOW] }));
    const milk = await pages.rowText(MILK_BELOW.name);
    for (const wanted of [BELOW_ZERO_BY_BOOKS, shownMinus('3.4', 'l'), name(SUSHI_WAREHOUSE), PROBABLY, FORGOTTEN_RECEIPT]) expect.soft(milk).toMatch(wanted);
    expect.soft(milk).not.toMatch(FORGOTTEN_COOKING);
    const sauce = await pages.rowText(SAUCE_BELOW.name);
    for (const wanted of [BELOW_ZERO_BY_BOOKS, shownMinus('0.25'), name(PIZZA_WAREHOUSE), PROBABLY, FORGOTTEN_COOKING]) expect.soft(sauce).toMatch(wanted);
    expect.soft(sauce, 'nobody buys a preparation').not.toMatch(FORGOTTEN_RECEIPT);
    expect.soft(await pages.rowText(SAFFRON_BELOW.name), 'less than can be shown is not nothing').not.toMatch(/(?<![\d,])0(,0+)? кг/);
    const { text } = await pages.toDo();
    expect(text, 'it is not a loss').not.toMatch(/₽|копе/i);
    expect(text).not.toMatch(BLAMED);
  });

  test('a dish that RMS does not know: its name, portions and revenue, and that its cost is not counted', async ({ page, pageLine, stock }) => {
    const pages = await openMorning(page, pageLine, stock, toDealWith({ unknownDishes: [ONE_DISH] }));
    const text = await pages.rowText(TOM_YUM);
    for (const wanted of [RMS_DOES_NOT_KNOW, /блюдо/i, /(?<!\d)14 порций/, shownFound('6860'), IN_28_DAYS, COST_NOT_COUNTED, name(DEAR)]) expect.soft(text).toMatch(wanted);
    expect(text).not.toMatch(BLAMED);
    expect(text, 'what to do about it').toMatch(TELL_WHOM);
    expect(text, 'whoever sets the system up needs the code').toMatch(new RegExp(`${TOM_YUM}.*код ${ONE_DISH.dishes[0]?.dishCode}(?!\\d)`, 'i'));
    expect(new Set(text.match(/6 860(,\d+)? ₽/g)).size, 'one sum is written in one way').toBe(1);
  });

  test('a dish of which the till has told no code: nothing stands in its place', async ({ page, pageLine, stock }) => {
    const pages = await openMorning(page, pageLine, stock, toDealWith({ unknownDishes: [NAMELESS_CODE] }));
    const text = await pages.rowText(TOM_YUM);
    expect(text).toMatch(TELL_WHOM);
    expect(text).not.toMatch(/(?<![а-яё])код(?![а-яё])/i);
  });

  test('less than a kopeck dearer is told in words that fit, also in the list and in the journal', async ({ page, pageLine, stock }) => {
    const pages = await openMorning(page, pageLine, stock, toDealWith({ priceRises: [CHEAP_SPICE, { ...CHEAP_SPICE, stockItemId: DEARER_EGGS.stockItemId, name: 'Перец', receipts: 2 }] }));
    expect.soft(await pages.rowText(CHEAP_SPICE.name)).toMatch(/поставка вышла дороже меньше чем на копейку/i);
    expect.soft(await pages.rowText('Перец')).toMatch(/поставки вышли дороже меньше чем на копейку/i);
    await pages.expectNoText(/на меньше/i);

    await pages.openRises();
    await pages.waitForBlock([name(CHEAP_SPICE.name), LESS_THAN_KOPECK]);
    await pages.expectNoText(/на меньше/i);
    pageLine.answerWith({ '/api/audit-log': { hasOlder: false, entries: prepared.JOURNAL.entries.map((entry) => ({ ...entry, lines: entry.lines.slice(0, 1).map((line) => ({ ...line, name: CHEAP_SPICE.name, extraCost: CHEAP_SPICE.extraCost })) })) } });
    await pages.open('journal');
    await pages.waitForBlock([name(CHEAP_SPICE.name), LESS_THAN_KOPECK]);
    await pages.expectNoText(/на меньше/i);
  });

  test('several of them: how many, the two with the most revenue, and how many more', async ({ page, pageLine, stock }) => {
    const pages = await openMorning(page, pageLine, stock, toDealWith({ unknownDishes: [FIVE_DISHES, TWO_DISHES] }));
    const five = await pages.rowText('Плов');
    for (const wanted of [RMS_DOES_NOT_KNOW, /(?<!\d)5 блюд(?![а-яё])/, /Плов.*Лагман/, /и ещ[её] 3(?!\d)/, shownFound('1200'), IN_28_DAYS, COST_NOT_COUNTED, TELL_WHOM]) expect.soft(five).toMatch(wanted);
    expect(five).not.toMatch(/Самса|Айран|Лепёшка/);
    const two = await pages.rowText('Морс облепиховый');
    for (const wanted of [/(?<!\d)2 блюда(?![а-яё])/, /Чай с чабрецом/, shownFound('450.5'), name(THRIFTY), TELL_WHOM]) expect.soft(two).toMatch(wanted);
    expect(two).not.toMatch(/и ещ[её]/);
    for (const text of [five, two]) expect(text, 'the codes of several do not fit here').not.toMatch(/(?<![а-яё])код(?![а-яё])/i);
  });

  test('every row leads where something can be done about it', async ({ page, pageLine, stock }) => {
    const pages = await openMorning(page, pageLine, stock, toDealWith({ unknownDishes: [ONE_DISH, TWO_DISHES, FIVE_DISHES] }));
    await expect(pages.row(TOM_YUM)).toHaveAttribute('href', `/venues/${DEAR_ID}/${DAY}`);
    await expect(pages.row('Морс'), 'the day of the last such sale').toHaveAttribute('href', `/venues/${THRIFTY_ID}/${TWO_DISHES.lastDay}`);
    await expect(pages.row('Плов'), 'nobody knows the venue').toHaveAttribute('href', '/shifts');
    pageLine.answerWith({ [TO_DEAL_WITH]: toDealWith({ unknownDishes: [WITHOUT_VENUE], belowZero: [MILK_BELOW], priceRises: [DEARER_CHICKEN] }) });
    await expect(pages.row(TOM_YUM)).toHaveAttribute('href', '/shifts', { timeout: PAGE_UPDATE_TIMEOUT_MS });
    await expect(pages.row(MILK_BELOW.name)).toHaveAttribute('href', /^\/stock(\?|$)/);
    await expect(pages.row(DEARER_CHICKEN.name)).toHaveAttribute('href', new RegExp(`^/${RISES_ADDRESS}([?#]|$)`));
  });

  test('eight of all kinds: the largest money first, those without at the end, five of them at first', async ({ page, pageLine, stock }) => {
    const pages = await openMorning(page, pageLine, stock, EIGHT);
    await expect(pages.row(TOM_YUM)).toBeVisible();
    expect(await pages.orderOf(IN_ORDER)).toEqual(IN_ORDER.slice(0, SHOWN_AT_FIRST));
    await expect(pages.showMore).toHaveText(shownRest(3));
    await pages.showMore.click();
    await expect(pages.row(SAUCE_BELOW.name)).toBeVisible();
    expect(await pages.orderOf(IN_ORDER)).toEqual(IN_ORDER);
    await expect(pages.main.getByRole('button', { name: shownRest(3) })).toHaveCount(0);
    pageLine.answerWith({ [TO_DEAL_WITH]: { ...EIGHT, priceRises: [DEARER_OIL, DEARER_NAPKINS] } });
    await expect(pages.row(DEARER_CHICKEN.name), 'what was opened stays open while the list changes').toHaveCount(0, { timeout: PAGE_UPDATE_TIMEOUT_MS });
    await expect(pages.row(SAUCE_BELOW.name)).toBeVisible();
  });

  test('five need no button, of six there is one more', async ({ page, pageLine, stock }) => {
    const five = toDealWith({ priceRises: [DEARER_CHICKEN, DEARER_OIL, DEARER_NAPKINS], belowZero: [MILK_BELOW, SAUCE_BELOW] });
    const pages = await openMorning(page, pageLine, stock, five);
    await expect(pages.row(SAUCE_BELOW.name)).toBeVisible();
    await pages.expectNoText(SHOW_MORE);
    pageLine.answerWith({ [TO_DEAL_WITH]: { ...five, unknownDishes: [ONE_DISH] } });
    await expect(pages.showMore).toHaveText(shownRest(1), { timeout: PAGE_UPDATE_TIMEOUT_MS });
    await expect(pages.row(SAUCE_BELOW.name)).toHaveCount(0);
  });

  test('each kind has a sign of its own, which is not only another colour', async ({ page, pageLine, stock }) => {
    const pages = await openMorning(page, pageLine, stock, toDealWith({ priceRises: [DEARER_CHICKEN], belowZero: [MILK_BELOW], unknownDishes: [ONE_DISH] }));
    const signs = [await pages.sign(DEARER_CHICKEN.name), await pages.sign(MILK_BELOW.name), await pages.sign(TOM_YUM)];
    expect(signs.every((sign) => sign.length > 0)).toBe(true);
    expect(new Set(signs).size).toBe(signs.length);
  });

  test('nothing to deal with: one quiet line and no zero', async ({ page, pageLine, stock }) => {
    const pages = await openMorning(page, pageLine, stock, NOTHING_TO_DEAL_WITH);
    await pages.expectText(NOTHING_TO_DO);
    await pages.expectNoText(ZERO);
    await pages.expectNoText(SHOW_MORE);
    await pages.expectNoText(TO_DO_FAILS);
    await pages.expectText(OVERSPENT);
  });

  for (const [what, shortages] of [['nothing is missing', NOTHING_OPEN], ['nobody has ever counted', NEVER_COUNTED]] as const) {
    test(`${what}: then there is really nothing to deal with`, async ({ page, pageLine, stock }) => {
      const pages = await openMorning(page, pageLine, stock, NOTHING_TO_DEAL_WITH, { '/api/shortages': shortages });
      await pages.expectText(NOTHING_AT_ALL);
      await pages.expectNoText(NOTHING_ELSE);
    });
  }

  test('something is missing: nobody is told that they are done, and the line follows the shortages', async ({ page, pageLine, stock }) => {
    const pages = await openMorning(page, pageLine, stock, NOTHING_TO_DEAL_WITH, { '/api/shortages': OF_S59 });
    await expect(pages.cardHeading).toBeVisible();
    await pages.expectText(NOTHING_ELSE);
    await pages.expectNoText(NOTHING_AT_ALL);
    expect((await pages.waitForBlock([NOTHING_ELSE])).text, 'the shortage has a card of its own').not.toMatch(ABOUT_SHORTAGES);
    pageLine.answerWith({ '/api/shortages': NOTHING_OPEN });
    await pages.expectText(NOTHING_AT_ALL, PAGE_UPDATE_TIMEOUT_MS);
    pageLine.answerWith({ '/api/shortages': OF_S59 });
    await pages.expectText(NOTHING_ELSE, PAGE_UPDATE_TIMEOUT_MS);
    await pages.expectNoText(NOTHING_AT_ALL);
  });

  for (const trouble of ['database down', 'server silent', 'something else', 'never'] as const) {
    test(`nobody knows whether something is missing, ${trouble}: the line does not say that all is done`, async ({ page, pageLine, stock }) => {
      const repair = await onlyOne(page, '/api/shortages', trouble);
      const pages = await openMorning(page, pageLine, stock, NOTHING_TO_DEAL_WITH, { '/api/shortages': NOTHING_OPEN });
      await pages.expectText(NOTHING_ELSE);
      await pages.expectNoText(NOTHING_AT_ALL);
      if (trouble === 'never') return;
      await repair();
      await pages.expectText(NOTHING_AT_ALL, PAGE_UPDATE_TIMEOUT_MS);
    });
  }

  test('a shortage stays in its own card and is not told here a second time', async ({ page, pageLine, stock }) => {
    const pages = await openMorning(page, pageLine, stock, EIGHT, { '/api/shortages': OF_S59 });
    await expect(pages.cardHeading).toBeVisible();
    expect((await pages.card()).text).toMatch(shownFound('282.48'));
    await pages.showMore.click();
    const { text } = await pages.toDo();
    expect(text).not.toMatch(ABOUT_SHORTAGES);
    expect(text).not.toMatch(/282,48/);
  });

  test('it is told although there was no shift yesterday', async ({ page, pageLine, stock }) => {
    const pages = await openMorning(page, pageLine, stock, EIGHT, { '/api/morning': morningOfOne(NO_SHIFT) });
    expect(await pages.rowText(DEARER_CHICKEN.name)).toMatch(shownExtraCost('1748'));
  });

  for (const trouble of ['database down', 'server silent', 'something else'] as const) {
    test(`only its own question fails, ${trouble}: the card says so, the rest stands, and it recovers by itself`, async ({ page, pageLine, stock }) => {
      const repair = await onlyOne(page, TO_DEAL_WITH, trouble);
      const pages = await openMorning(page, pageLine, stock, EIGHT, { '/api/shortages': OF_S59 });
      const theRest = async () => {
        await pages.expectText(OVERSPENT);
        for (const heading of [/^фудкост/i, /^выручка/i, /^недостач/i, /^заведения/i]) await expect(pages.part(heading)).toBeVisible();
      };
      await theRest();
      await pages.expectText(TO_DO_FAILS);
      for (const claim of [NOTHING_TO_DO, /1 748/, ZERO]) await pages.expectNoText(claim);
      await theRest();
      await repair();
      await expect(pages.row(DEARER_CHICKEN.name)).toBeVisible({ timeout: PAGE_UPDATE_TIMEOUT_MS });
      await pages.expectNoText(TO_DO_FAILS);
    });
  }

  test('the question about the shortages fails: this card stands', async ({ page, pageLine, stock }) => {
    await onlyOne(page, '/api/shortages', 'database down');
    const pages = await openMorning(page, pageLine, stock, EIGHT);
    expect(await pages.rowText(DEARER_CHICKEN.name)).toMatch(shownExtraCost('1748'));
    await pages.expectNoText(NOTHING_TO_DO);
  });

  test('while the answer is on its way, nothing is claimed, and the rest is there already', async ({ page, pageLine, stock }) => {
    await onlyOne(page, TO_DEAL_WITH, 'never');
    const pages = await openMorning(page, pageLine, stock, EIGHT);
    await pages.expectText(OVERSPENT);
    for (const claim of [NOTHING_TO_DO, TO_DO_FAILS, ZERO]) await pages.expectNoText(claim);
  });

  test('it follows the server without a new load: a row comes, and goes as soon as its reason is gone', async ({ page, pageLine, stock }) => {
    const pages = await openMorning(page, pageLine, stock, NOTHING_TO_DEAL_WITH);
    await pages.expectText(NOTHING_TO_DO);
    pageLine.answerWith({ [TO_DEAL_WITH]: toDealWith({ belowZero: [MILK_BELOW], priceRises: [DEARER_CHICKEN] }) });
    await expect(pages.row(MILK_BELOW.name)).toBeVisible({ timeout: PAGE_UPDATE_TIMEOUT_MS });
    await pages.expectNoText(NOTHING_TO_DO);
    pageLine.answerWith({ [TO_DEAL_WITH]: toDealWith({ priceRises: [DEARER_CHICKEN] }) });
    await expect(pages.row(MILK_BELOW.name)).toHaveCount(0, { timeout: PAGE_UPDATE_TIMEOUT_MS });
    pageLine.answerWith({ [TO_DEAL_WITH]: NOTHING_TO_DEAL_WITH });
    await pages.expectText(NOTHING_TO_DO, PAGE_UPDATE_TIMEOUT_MS);
  });

  for (const [what, viewport] of [['a phone', { width: PHONE_WIDTH, height: 740 }], ['a computer', { width: 1024, height: 900 }]] as const) {
    test(`it stands below «Недостача» and above «Заведения», on ${what}`, async ({ page, pageLine, stock }) => {
      await page.setViewportSize(viewport);
      const pages = await openMorning(page, pageLine, stock, EIGHT, { '/api/shortages': OF_S59 });
      await expect(pages.toDoHeading).toBeVisible();
      await expect(pages.cardHeading).toBeVisible();
      const [toDo, shortages] = [await pages.toDo(), await pages.card()];
      expect(toDo.box.y).toBeGreaterThanOrEqual(shortages.box.y + shortages.box.height);
      expect((await pages.part(/^заведения/i).boundingBox())?.y).toBeGreaterThanOrEqual(toDo.box.y + toDo.box.height - (await page.evaluate(() => window.scrollY)));
    });
  }
});

test.describe('all goods that have become dearer', () => {
  test('by warehouse, with everything about each of them', async ({ page, pageLine, stock }) => {
    const pages = await openList(page, pageLine, stock);
    const rows = [
      [DEARER_CHICKEN, [shownNewPrice('340', '386'), shownPercent('13.5'), shownFound('1748'), /24 декабря/, name(FARM)]],
      [DEARER_OIL, [shownNewPrice('612.5', '775', 'l'), shownPercent('26.5'), shownFound('812.5'), /10 декабря/]],
      [DEARER_EGGS, [shownNewPrice('10', '12.35', 'piece'), shownPercent('23.5'), shownFound('120.6'), /20 декабря/]],
      [DEARER_NAPKINS, [shownNewPrice('0.3', '0.45', 'piece'), shownPercent('50'), shownFound('30')]],
    ] as const;
    for (const [item, patterns] of rows) {
      const row = await pages.waitForBlock([name(item.name), ...patterns]);
      for (const [other] of rows) if (other !== item) expect.soft(row.text, `the row of «${item.name}» alone`).not.toMatch(name(other.name));
      await expect(pages.checkbox(item)).toBeVisible();
      await expect(pages.checkbox(item)).not.toBeChecked();
    }
    const parts = [await pages.textBetween(PIZZA_WAREHOUSE, SUSHI_WAREHOUSE), await pages.textBetween(SUSHI_WAREHOUSE, COMMON_WAREHOUSE), await pages.textBetween(COMMON_WAREHOUSE)];
    for (const [index, items] of [[DEARER_CHICKEN, DEARER_EGGS], [DEARER_OIL], [DEARER_NAPKINS]].entries()) {
      const places = items.map((item) => parts[index]?.indexOf(item.name) ?? -1);
      expect(places.every((place) => place >= 0), `everything of warehouse ${index + 1} stands there`).toBe(true);
      expect(places, 'the largest first').toEqual(places.toSorted((one, other) => one - other));
    }
    for (const wanted of [name(PIZZA_VENUE), name(SUSHI_VENUE), DEARER_DELIVERIES]) await pages.expectText(wanted);
    for (const never of [NOT_FOR_PEOPLE, BLAMED, ZERO, ABOUT_SHORTAGES]) await pages.expectNoText(never);
    await expect(page.getByRole('banner').getByRole('link', { name: 'Утро', exact: true }), 'it belongs to the morning').toHaveAttribute('aria-current', /page|true/);
    await expect(page).toHaveTitle(/подорожавш/i);
  });

  test('a price that does not end is shown in kopecks, and the exact texts of price and money are sent', async ({ page, pageLine, stock }) => {
    pageLine.answerWith({ 'POST /api/price-rise-reviews': { id: ENDLESS.stockItemId } });
    const pages = await openList(page, pageLine, stock, toDealWith({ priceRises: [ENDLESS] }));
    await pages.waitForBlock([name(ENDLESS.name), shownNewPrice('106.67', '121.38'), shownFound('42.67')]);
    await pages.choose(WHO_REVIEWED, ANNA);
    await pages.checkbox(ENDLESS).click();
    await pages.mainButton.click();
    await expect.poll(() => pageLine.sent.map(({ body }) => body['priceRises'])).toEqual([[{ warehouseId: ENDLESS.warehouseId, stockItemId: ENDLESS.stockItemId, lastReceiptId: ENDLESS.lastReceiptId, price: ENDLESS.price, extraCost: ENDLESS.extraCost }]]);
  });

  test('it says what the mark means before anybody makes it: the next receipt is compared with the new price, and a mistyped one is corrected first', async ({ page, pageLine, stock }) => {
    const pages = await openList(page, pageLine, stock);
    await expect(pages.choice(WHO_REVIEWED)).toBeVisible();
    await expect(pages.mainButton).toHaveText(/отметить разобранн/i);
    await pages.expectText(FROM_NOW_ON);
    await pages.expectText(CORRECT_IT_FIRST);
    await pages.expectNoText(PROMISES_TOO_MUCH);
  });

  test('every row has a way to the correction of its last receipt, which is no part of the choice', async ({ page, pageLine, stock }) => {
    const pages = await openList(page, pageLine, stock);
    for (const item of [DEARER_CHICKEN, DEARER_OIL, DEARER_EGGS, DEARER_NAPKINS]) {
      const link = pages.correctionOf(item.lastReceiptId);
      await expect(link, item.name).toBeVisible();
      expect(await link.evaluate((one) => one.closest('label') === null), 'outside of the label').toBe(true);
      await expect(pages.checkbox(item)).not.toHaveAccessibleDescription(/исправить/i);
      const row = await pages.waitForBlock([name(item.name), CORRECT_THE_PRICE_IN_ROW]);
      for (const other of [DEARER_CHICKEN, DEARER_OIL, DEARER_EGGS, DEARER_NAPKINS]) if (other !== item) expect(row.text, 'each beside its own item').not.toMatch(name(other.name));
    }
  });

  test('one, several, all of a warehouse, and none again: the bar says how many', async ({ page, pageLine, stock }) => {
    const pages = await openList(page, pageLine, stock);
    await pages.checkbox(DEARER_CHICKEN).click();
    await pages.expectChoice(1, '1748.00');
    await pages.checkbox(DEARER_NAPKINS).click();
    await pages.expectChoice(2, '1778.00');
    await pages.expectChosen(DEARER_CHICKEN, DEARER_NAPKINS);
    await pages.checkbox(DEARER_CHICKEN).click();
    await pages.chooseAll.click();
    await pages.expectChoice(3, '1898.60');
    await pages.expectChosen(DEARER_CHICKEN, DEARER_EGGS, DEARER_NAPKINS);
    await pages.chooseAll.click();
    await pages.checkbox(DEARER_NAPKINS).click();
    await pages.expectNoChoice();
  });

  for (const [what, act, words] of [
    ['a choice', (pages: ToDealWithPages) => pages.choose(WHO_REVIEWED, ANNA), /выберите|отметьте|ничего не выбра|не выбран/i],
    ['a person', (pages: ToDealWithPages) => pages.checkbox(DEARER_EGGS).click(), /выберите[^.]{0,40}(себя|кто|человек|сотрудник)|кто разобрал[^.]{0,40}выберите/i],
  ] as const) {
    test(`without ${what} nothing is sent, and the page says what is missing`, async ({ page, pageLine, stock }) => {
      const pages = await openList(page, pageLine, stock);
      await act(pages);
      if (await pages.mainButton.isEnabled()) await pages.mainButton.click();
      await pages.expectText(words);
      expect(pageLine.sent).toEqual([]);
    });
  }

  test('more than 200 chosen: said in words, nothing is sent, and the choice stays', async ({ page, pageLine, stock }) => {
    const pages = await openList(page, pageLine, stock, TOO_MANY);
    await pages.choose(WHO_REVIEWED, ANNA);
    await pages.chooseAll.click();
    await pages.expectChoice(201, '201.00');
    if (await pages.mainButton.isEnabled()) await pages.mainButton.click();
    await pages.expectText(MOST_AT_ONCE);
    expect(pageLine.sent).toEqual([]);
    await pages.expectChoice(201, '201.00');
  });

  for (const [what, changes] of [
    ['another price of the same receipt', { price: '410', percent: '20.6', extraCost: '2660' }],
    ['another receipt at the same price', { lastReceiptId: DEARER_OIL.lastReceiptId, receipts: 2, extraCost: '2208' }],
    ['more money, for example because of a late receipt in between', { receipts: 2, extraCost: '2208' }],
    ['another price to compare with', { earlierPrice: '300', percent: '28.7' }],
  ] as const) {
    test(`a chosen one that is another one now is not chosen any more: ${what}`, async ({ page, pageLine, stock }) => {
      const pages = await openList(page, pageLine, stock);
      await pages.choose(WHO_REVIEWED, OLGA);
      await pages.checkbox(DEARER_CHICKEN).click();
      await pages.checkbox(DEARER_OIL).click();
      pageLine.answerWith({ [TO_DEAL_WITH]: { ...FOUR_RISES, priceRises: [{ ...DEARER_CHICKEN, ...changes }, DEARER_OIL, DEARER_EGGS] } });
      const row = await pages.waitForBlock([name(DEARER_CHICKEN.name), SEE_AGAIN], PAGE_UPDATE_TIMEOUT_MS);
      expect(row.text).not.toMatch(name(DEARER_OIL.name));
      await pages.expectChosen(DEARER_OIL);
      await pages.expectChoice(1, '812.50');
      expect(await pages.chosen(WHO_REVIEWED)).toContain(OLGA);
    });
  }

  test('nothing has become dearer: said so, and there is nothing to be marked', async ({ page, pageLine, stock }) => {
    const pages = await openList(page, pageLine, stock, toDealWith({ belowZero: [MILK_BELOW], unknownDishes: [ONE_DISH] }));
    await pages.expectText(NO_RISES);
    await expect(pages.mainButton).toHaveCount(0);
    await pages.expectNoText(name(MILK_BELOW.name));
    await pages.expectNoText(name(TOM_YUM));
    await pages.expectNoText(ZERO);
  });
});

test.describe('the states of the page', () => {
  const content = [name(DEARER_CHICKEN.name), shownFound('1748')];

  test('it says that it is loading, and then shows what has come', async ({ page, pageLine, stock }) => {
    pageLine.answerWith(FULL);
    const release = pageLine.hold();
    const pages = await pagesOf(stock, page);
    await pages.openRises();
    await pages.expectText(LOADING);
    for (const claim of [NO_RISES, /₽/, /не отвечает|недоступн|ошибк/i]) await pages.expectNoText(claim);
    release();
    await pages.waitForBlock(content, PAGE_UPDATE_TIMEOUT_MS);
    await pages.expectNoText(/загружа/i);
  });

  for (const [trouble, text] of [['server silent', SERVER_SILENT], ['proxy answers', SERVER_SILENT], ['database down', DATABASE_DOWN]] as const) {
    test(`${trouble}: the page says so, gives advice and recovers`, async ({ page, pageLine, stock }) => {
      pageLine.answerWith(FULL);
      pageLine.breakFor('questions', trouble);
      const pages = await pagesOf(stock, page);
      await pages.openRises();
      await pages.expectText(text);
      expect(await pages.text()).toMatch(ADVICE);
      for (const claim of [NO_RISES, /₽/]) await pages.expectNoText(claim);
      pageLine.repair();
      await pages.waitForBlock(content, PAGE_UPDATE_TIMEOUT_MS);
      await pages.expectNoText(text);
    });
  }

  test('a trouble that comes later is told above, and the list and the choice stay', async ({ page, pageLine, stock }) => {
    const pages = await openList(page, pageLine, stock);
    await pages.checkbox(DEARER_EGGS).click();
    pageLine.breakFor('questions', 'server silent');
    await pages.expectText(SERVER_SILENT, PAGE_UPDATE_TIMEOUT_MS + 10_000);
    await pages.waitForBlock(content);
    await pages.expectChosen(DEARER_EGGS);
  });
});

test('the journal: who has reviewed what, where, from which price to which, and what it has cost', async ({ page, pageLine, stock }) => {
  pageLine.answerWith(FULL);
  const pages = await pagesOf(stock, page);
  await pages.open('journal');
  const entry = await pages.waitForBlock([/подорожа|разобрал/i, name(OLGA), /13:15/, name(DEARER_CHICKEN.name), /340(,00)? ₽.{0,20}386(,00)? ₽/, shownFound('1748'), name(PIZZA_WAREHOUSE), name(DEARER_OIL.name), /612,50 ₽.{0,20}775(,00)? ₽/, shownFound('812.5'), name(SUSHI_WAREHOUSE)]);
  expect(entry.text).not.toMatch(NOT_FOR_PEOPLE);
  expect(entry.text).not.toMatch(BLAMED);
  expect(entry.text).not.toMatch(ABOUT_SHORTAGES);
  await expect(pages.main.getByRole('link', { name: /исправить цену/i }), 'a review cannot be corrected').toHaveCount(0);
});

test.describe('S51: phone, contrast and themes', () => {
  test.use({ viewport: { width: PHONE_WIDTH, height: 640 }, isMobile: true, hasTouch: true, contextOptions: { reducedMotion: 'reduce' } });

  interface View {
    readonly open: (pages: ToDealWithPages) => Promise<void>;
    readonly answers?: Readonly<Record<string, unknown>>;
    readonly prepare?: (line: PageLine, page: Page) => unknown;
    readonly act?: (pages: ToDealWithPages) => Promise<unknown>;
    readonly landmark: RegExp;
  }
  const morning = (pages: ToDealWithPages) => pages.openMorning();
  const list = (pages: ToDealWithPages) => pages.openRises();
  const views: Readonly<Record<string, View>> = {
    'the morning with all eight': { open: morning, act: (pages) => pages.showMore.click(), landmark: name(SAUCE_BELOW.name) },
    'the morning with large numbers': { open: morning, answers: { [TO_DEAL_WITH]: LARGE }, landmark: /99 999 999,99 ₽/ },
    'the morning with nothing to do': { open: morning, answers: { [TO_DEAL_WITH]: NOTHING_TO_DEAL_WITH }, landmark: NOTHING_TO_DO },
    'the morning whose card fails': { open: morning, prepare: (_line, page) => onlyOne(page, TO_DEAL_WITH, 'database down'), landmark: TO_DO_FAILS },
    'the list with a choice': { open: list, answers: { [TO_DEAL_WITH]: FOUR_RISES }, act: (pages) => pages.chooseAll.click(), landmark: /выбрано[^\d]{0,5}2/i },
    'the list with large numbers': { open: list, answers: { [TO_DEAL_WITH]: LARGE }, landmark: /9 876 543,21 ₽/ },
    'the list that is empty': { open: list, answers: { [TO_DEAL_WITH]: NOTHING_TO_DEAL_WITH }, landmark: NO_RISES },
    'the list on its way': { open: list, prepare: (line) => line.hold(), landmark: LOADING },
    'the list without a server': { open: list, prepare: (line) => line.breakFor('questions', 'server silent'), landmark: SERVER_SILENT },
    'the journal with a review': { open: (pages) => pages.open('journal'), landmark: name(DEARER_OIL.name) },
  };

  for (const [what, { open, answers = {}, prepare, act, landmark }] of Object.entries(views)) {
    test(`readable at ${PHONE_WIDTH} px in both themes: ${what}`, async ({ page, pageLine, stock }) => {
      pageLine.answerWith({ ...FULL, ...answers });
      await prepare?.(pageLine, page);
      const pages = await pagesOf(stock, page);
      await open(pages);
      await act?.(pages);
      await pages.expectText(landmark);
      const width = await measureWidth(page);
      expect.soft(width.viewportWidth, 'the page must use the width of the phone').toBe(PHONE_WIDTH);
      expect.soft(width.contentWidth, 'no horizontal scroll').toBeLessThanOrEqual(PHONE_WIDTH);
      expect.soft(width.cutTexts, 'no text outside of the screen').toEqual([]);
      expect.soft(await findSmallButtons(page), 'buttons smaller than 44x44').toEqual([]);
      for (const link of await page.locator(`main a[href^="/${RISES_ADDRESS}"], main a[href^="/stock"], main a[href="/shifts"]`).all()) expect.soft((await link.boundingBox())?.height ?? 0, 'the height of a row').toBeGreaterThanOrEqual(MIN_BUTTON_SIZE);
      for (const colorScheme of COLOR_SCHEMES) {
        await page.emulateMedia({ colorScheme });
        const contrasts = await measureTextContrast(page);
        expect.soft(contrasts.length, 'the page has text to measure').toBeGreaterThan(0);
        expect.soft(contrasts.filter(({ ratio }) => ratio < MIN_CONTRAST), `text with low contrast in the ${colorScheme} theme`).toEqual([]);
        await test.info().attach(`${what}, ${colorScheme}`, { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });
      }
    });
  }

  test('with one hand: the whole row chooses, and the bar stays at the lower edge', async ({ page, pageLine, stock }) => {
    const pages = await openList(page, pageLine, stock);
    let isChosen = false;
    for (const text of [DEARER_CHICKEN.name, '386', '1 748', '24 декабря']) {
      await pages.tapOn(DEARER_CHICKEN, text);
      isChosen = !isChosen;
      if (isChosen) await expect(pages.checkbox(DEARER_CHICKEN), `a thumb on «${text}»`).toBeChecked();
      else await expect(pages.checkbox(DEARER_CHICKEN), `a thumb on «${text}»`).not.toBeChecked();
    }
    for (const to of [0, 100_000]) {
      await page.evaluate((top) => window.scrollTo(0, top), to);
      await expect(pages.mainButton, 'the thumb finds the button at both ends of the list').toBeInViewport({ ratio: 1 });
    }
  });
});
