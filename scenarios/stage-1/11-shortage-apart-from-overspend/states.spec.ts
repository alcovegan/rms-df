import type { Page } from '@playwright/test';

import { DATABASE_DOWN, LOADING, SERVER_SILENT } from '../../support/app-page.js';
import { shownFound } from '../../support/count-pages.js';
import { MOST, NOT_FOR_PEOPLE, OVERSPENT, shownKopecks, ZERO } from '../../support/morning-pages.js';
import type { PageLine } from '../../support/page-line.js';
import { morningOfOne, NO_SHIFT, NO_TARGET, S5, THREE } from '../../support/prepared-morning.js';
import * as prepared from '../../support/prepared-shortages.js';
import { findSmallButtons, measureTextContrast, measureWidth, MIN_BUTTON_SIZE, MIN_CONTRAST, PHONE_WIDTH } from '../../support/readability.js';
import {
  ALL_REVIEWED,
  CARD_FAILS,
  INTO_JOURNAL,
  LOOK_AT_ALL,
  MOST_AT_ONCE,
  NEVER_COUNTED,
  NO_SHORTAGES,
  NOT_IN_OVERSPEND,
  NOTHING_CHANGES,
  NOTHING_CHOSEN,
  NOTHING_LEFT,
  OPEN_RESULT,
  OVERSPEND,
  REASONS,
  sentencesOfBoth,
  SHORTAGES_ADDRESS,
  ShortagesPages,
  shownChosen,
  shownMissing,
  shownPreviousSurplus,
  shownReviewedBefore,
  WHAT_IT_IS,
  WHO_REVIEWED,
} from '../../support/shortages-pages.js';
import { expect, test } from '../../support/shortages-system.js';
import { ADVICE, PAGE_UPDATE_TIMEOUT_MS } from '../../support/status-page.js';
import { shownQuantity } from '../../support/stock-pages.js';
import type { StockSystem } from '../../support/stock-system.js';

/** Every state of the card and of the page of the shortages (S50), what they say and what they never say, and how they look (S51). */
test.describe.configure({ mode: 'default', timeout: 60_000 });
test.use({ timezoneId: 'Europe/Moscow' });

const { CHICKEN_SHORTAGE, COMMON_WAREHOUSE, EGGS, FLOUR, FREE, FULL, NAPKINS, NEVER_COUNTED: NOBODY_COUNTED, NOTHING_OPEN, OF_S59, OIL, only, PIZZA_VENUE, PIZZA_WAREHOUSE, SAFFRON, SAUCE, SEVEN, SUSHI_VENUE, SUSHI_WAREHOUSE, TOO_MANY } = prepared;
const SHORTAGES = '/api/shortages';
const COLOR_SCHEMES = ['light', 'dark'] as const;

const name = (text: string) => new RegExp(text.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`));

async function pagesOf(stock: StockSystem, page: Page, now?: string): Promise<ShortagesPages> {
  const pages = new ShortagesPages(page, stock.system.webUrl);
  await pages.liveAt(now);
  return pages;
}

/** The morning with these shortages. */
async function openMorning(page: Page, pageLine: PageLine, stock: StockSystem, shortages: object, morning: object = morningOfOne(S5), now?: string): Promise<ShortagesPages> {
  pageLine.answerWith({ ...FULL, '/api/morning': morning, [SHORTAGES]: shortages });
  const pages = await pagesOf(stock, page, now);
  await pages.openMorning();
  return pages;
}

async function openList(page: Page, pageLine: PageLine, stock: StockSystem, shortages: object = SEVEN, now?: string): Promise<ShortagesPages> {
  pageLine.answerWith({ ...FULL, [SHORTAGES]: shortages });
  const pages = await pagesOf(stock, page, now);
  await pages.openShortages();
  return pages;
}

/** Breaks or changes only the question about the shortages. A route that comes later is asked first. */
async function onlyShortages(page: Page, trouble: 'database down' | 'server silent' | 'something else' | 'never'): Promise<() => Promise<void>> {
  const pattern = `**${SHORTAGES}`;
  await page.route(pattern, async (route) => {
    if (trouble === 'database down') return route.fulfill({ status: 503, json: { error: 'database_unavailable' } });
    if (trouble === 'server silent') return route.abort('connectionrefused');
    if (trouble === 'something else') return route.fulfill({ json: { warehouses: 'нет' } });
    // Nobody answers at all.
  });
  return () => page.unroute(pattern);
}

test.describe('the card «Недостача» on the morning screen', () => {
  test('S59: 282.48 ₽ of chicken beside an overspend of 34.66, and never one sum of both', async ({ page, pageLine, stock }) => {
    const pages = await openMorning(page, pageLine, stock, OF_S59);
    await expect(pages.cardHeading).toBeVisible();
    const { text } = await pages.card();
    for (const wanted of [shownFound('282.48'), WHAT_IT_IS, NOT_IN_OVERSPEND, /Куриное филе/, shownQuantity('0.8'), name(PIZZA_WAREHOUSE), /с начала уч[её]та,? 15 ноября/i]) expect.soft(text).toMatch(wanted);
    await expect(pages.wayToShortages).toBeVisible();
    await expect(pages.wayToShortages).toHaveText(/^\s*посмотреть\s*$/i);

    const bright = await pages.brightText();
    expect(bright).toMatch(OVERSPENT);
    expect(bright).toMatch(shownKopecks('34.655'));
    expect(bright, 'the bright card is about the dishes only').not.toMatch(/недостач|282,48|не хватает/i);
    const whole = await pages.everything();
    expect(whole, 'nobody adds them up').not.toMatch(/317,1[34]/);
    expect(whole).not.toMatch(REASONS);
    expect(sentencesOfBoth(whole, shownKopecks('34.655'), shownFound('282.48')), 'neither is the reason of the other').toEqual([]);
  });

  test('seven of them: the sum, the three largest with everything about them, and the way to all', async ({ page, pageLine, stock }) => {
    const pages = await openMorning(page, pageLine, stock, SEVEN, THREE);
    await expect(pages.cardHeading).toBeVisible();
    const { text } = await pages.card();
    expect(text).toMatch(shownFound('2845.79'));
    const rows = [
      [FLOUR, [shownQuantity('28.8'), shownFound('1036.8'), name(PIZZA_WAREHOUSE), /с 12 по 26 декабря/]],
      [OIL, [shownQuantity('1.25', 'l'), shownFound('812.5'), name(SUSHI_WAREHOUSE), /с начала уч[её]та,? 1 декабря/i]],
      [SAUCE, [shownQuantity('1.8'), shownFound('540'), name(PIZZA_WAREHOUSE), /за 26 декабря/]],
    ] as const;
    for (const [item, patterns] of rows) {
      const row = await pages.waitForBlock([name(item.name), ...patterns]);
      for (const [other] of rows) if (other !== item) expect.soft(row.text, `the row of «${item.name}» alone`).not.toMatch(name(other.name));
    }
    const places = rows.map(([item]) => text.indexOf(item.name));
    expect(places, 'the largest first').toEqual(places.toSorted((one, other) => one - other));
    for (const { name: other } of [CHICKEN_SHORTAGE, EGGS, SAFFRON, NAPKINS]) expect.soft(text, 'only three').not.toContain(other);
    await expect(pages.wayToShortages).toHaveText(/посмотреть все 7/i);
    // 1175.30 + 2845.79
    expect(await pages.everything()).not.toMatch(/4 021,(08|09)/);
    await pages.wayToShortages.click();
    await expect(page).toHaveURL(`${stock.system.webUrl}${SHORTAGES_ADDRESS}`);
    await expect(pages.shortagesHeading).toBeVisible();
  });

  test('nothing is missing: one quiet line with the last count, and no zero', async ({ page, pageLine, stock }) => {
    const pages = await openMorning(page, pageLine, stock, NOTHING_OPEN);
    await pages.waitForBlock([NO_SHORTAGES, /последний раз считали 26 декабря/i]);
    await pages.expectNoText(ZERO);
    await pages.expectNoText(NOT_IN_OVERSPEND);
    await pages.expectNoText(NEVER_COUNTED);
    await pages.expectText(OVERSPENT);
  });

  test('nobody has ever counted: said so, with the way to the count', async ({ page, pageLine, stock }) => {
    const pages = await openMorning(page, pageLine, stock, NOBODY_COUNTED);
    await pages.expectText(NEVER_COUNTED);
    await pages.expectNoText(NO_SHORTAGES);
    await pages.expectNoText(ZERO);
    await pages.wayToCount.click();
    await expect(pages.countHeading).toBeVisible();
  });

  for (const [what, morning] of [['no shift yesterday', morningOfOne(NO_SHIFT)], ['no target', morningOfOne(NO_TARGET, { target: null })]] as const) {
    test(`the shortage is told although there is ${what}`, async ({ page, pageLine, stock }) => {
      const pages = await openMorning(page, pageLine, stock, OF_S59, morning);
      await expect(pages.cardHeading).toBeVisible();
      expect((await pages.card()).text).toMatch(shownFound('282.48'));
      await pages.expectNoText(OVERSPENT);
      await pages.expectNoText(ZERO);
    });
  }

  for (const trouble of ['database down', 'server silent', 'something else'] as const) {
    test(`only the question about the shortages fails, ${trouble}: the card says so, the rest stands, and it recovers by itself`, async ({ page, pageLine, stock }) => {
      const repair = await onlyShortages(page, trouble);
      const pages = await openMorning(page, pageLine, stock, OF_S59);
      const theRest = async () => {
        await pages.expectText(OVERSPENT);
        await pages.expectText(shownKopecks('34.655'));
        await expect(pages.part(/фудкост/i)).toBeVisible();
        await expect(pages.part(/выручка/i)).toBeVisible();
        await expect(pages.part(/заведения/i)).toBeVisible();
      };
      await theRest();
      await pages.expectText(CARD_FAILS);
      for (const claim of [NO_SHORTAGES, NEVER_COUNTED, ZERO, /282,48/]) await pages.expectNoText(claim);
      await theRest();
      await repair();
      await pages.expectText(shownFound('282.48'), PAGE_UPDATE_TIMEOUT_MS);
      await pages.expectNoText(CARD_FAILS);
    });
  }

  test('while the answer is on its way, nothing is claimed, and the rest is there already', async ({ page, pageLine, stock }) => {
    await onlyShortages(page, 'never');
    const pages = await openMorning(page, pageLine, stock, OF_S59);
    await pages.expectText(OVERSPENT);
    for (const claim of [NO_SHORTAGES, NEVER_COUNTED, ZERO, CARD_FAILS]) await pages.expectNoText(claim);
  });

  test('worth nothing: the quantity without money, no sum of nothing, and beside others only their sum', async ({ page, pageLine, stock }) => {
    const pages = await openMorning(page, pageLine, stock, only(FREE));
    await expect(pages.cardHeading).toBeVisible();
    const alone = (await pages.card()).text;
    expect(alone).toMatch(name(FREE.name));
    expect(alone).toMatch(shownQuantity('3', 'piece'));
    expect(alone, 'nothing has money, so there is none').not.toMatch(/₽|копе/i);
    pageLine.answerWith({ [SHORTAGES]: only(CHICKEN_SHORTAGE, FREE) });
    await pages.expectText(shownFound('282.48'), PAGE_UPDATE_TIMEOUT_MS);
    const row = await pages.waitForBlock([name(FREE.name), shownQuantity('3', 'piece')]);
    expect(row.text).not.toMatch(/₽|копе/i);
    await pages.expectNoText(ZERO);
  });

  test('it follows the server without a new load', async ({ page, pageLine, stock }) => {
    const pages = await openMorning(page, pageLine, stock, NOTHING_OPEN);
    await pages.expectText(NO_SHORTAGES);
    pageLine.answerWith({ [SHORTAGES]: SEVEN });
    await pages.expectText(shownFound('2845.79'), PAGE_UPDATE_TIMEOUT_MS);
    await pages.expectNoText(NO_SHORTAGES);
    pageLine.answerWith({ [SHORTAGES]: NOTHING_OPEN });
    await pages.expectText(NO_SHORTAGES, PAGE_UPDATE_TIMEOUT_MS);
  });

  for (const colorScheme of COLOR_SCHEMES) {
    test(`another matter: neither the bright colour nor red, in the ${colorScheme} theme`, async ({ page, pageLine, stock }) => {
      await page.emulateMedia({ colorScheme });
      const pages = await openMorning(page, pageLine, stock, SEVEN);
      await pages.expectText(OVERSPENT);
      const { color } = await pages.card();
      const bright = await pages.main.getByText(OVERSPENT).first().evaluate((element) => {
        const context = new OffscreenCanvas(1, 1).getContext('2d');
        for (let one: Element | null = element; one && context; one = one.parentElement) {
          const { backgroundColor } = getComputedStyle(one);
          if (/^(transparent|rgba\(0, 0, 0, 0\))$/.test(backgroundColor)) continue;
          context.fillStyle = backgroundColor;
          context.fillRect(0, 0, 1, 1);
          return [...context.getImageData(0, 0, 1, 1).data].slice(0, 3);
        }
        return [];
      });
      expect(color).not.toEqual(bright);
      const [red = 0, green = 0, blue = 0] = color;
      expect(red - Math.max(green, blue), 'not red as a whole').toBeLessThan(25);
    });
  }

  for (const [what, viewport] of [['a phone', { width: PHONE_WIDTH, height: 740 }], ['a computer', { width: 1024, height: 900 }]] as const) {
    test(`it stands below «Фудкост» and «Выручка» and above «Заведения», on ${what}`, async ({ page, pageLine, stock }) => {
      await page.setViewportSize(viewport);
      const pages = await openMorning(page, pageLine, stock, SEVEN);
      await expect(pages.cardHeading).toBeVisible();
      const topOf = async (heading: RegExp) => (await pages.part(heading).boundingBox())?.y ?? Number.NaN;
      const own = (await pages.cardHeading.boundingBox())?.y ?? Number.NaN;
      expect(own).toBeGreaterThan(Math.max(await topOf(/фудкост/i), await topOf(/выручка/i)) + 100);
      expect(await topOf(/заведения/i)).toBeGreaterThan(own + 100);
    });
  }
});

test.describe('the period in words', () => {
  const at = (day: string, time = '12:00:00') => `${day}T${time}.000Z`;
  const counted = (since: string, isFirst: boolean, countedAt: string) => only({ ...CHICKEN_SHORTAGE, since: { at: since, isFirst }, countedAt });
  for (const [what, shortages, now, words] of [
    ['one month', counted(at('2026-12-12'), false, at('2026-12-26')), at('2026-12-26', '20:00:00'), /с 12 по 26 декабря/],
    ['two months', counted(at('2026-11-28'), false, at('2026-12-03')), at('2026-12-26'), /с 28 ноября по 3 декабря/],
    ['two years', counted(at('2026-12-28'), false, at('2027-01-03')), at('2027-01-03', '20:00:00'), /с 28 декабря 2026 (г\.? |года )?по 3 января/],
    ['one day', counted(at('2026-12-26', '05:00:00'), false, at('2026-12-26')), at('2026-12-26', '20:00:00'), /за 26 декабря/],
    ['since the beginning', counted(at('2026-12-01'), true, at('2026-12-26')), at('2026-12-26', '20:00:00'), /с начала уч[её]та,? 1 декабря/i],
    // 22:30 UTC on the 11th is half past one at night on the 12th for the reader.
    ['by the clock of the reader', counted(at('2026-12-11', '22:30:00'), false, at('2026-12-25', '21:30:00')), at('2026-12-26', '20:00:00'), /с 12 по 26 декабря/],
  ] as const) {
    test(`${what}, on the card and in the list`, async ({ page, pageLine, stock }) => {
      const pages = await openMorning(page, pageLine, stock, shortages, morningOfOne(S5), now);
      await pages.expectText(words);
      await pages.openShortages();
      await pages.waitForBlock([/Куриное филе/, words]);
      await pages.expectNoText(NOT_FOR_PEOPLE);
    });
  }
});

test.describe('all shortages', () => {
  test('by warehouse, with everything about each of them and the way to its count', async ({ page, pageLine, stock }) => {
    const pages = await openList(page, pageLine, stock);
    const rows = [
      [FLOUR, [shownMissing('28.8'), shownFound('1036.8'), /с 12 по 26 декабря/, name(prepared.ANNA), /12:20/]],
      [SAUCE, [shownMissing('1.8'), shownFound('540'), /за 26 декабря/, name(prepared.ANNA)]],
      [CHICKEN_SHORTAGE, [shownMissing('0.8'), shownFound('282.48'), /с 12 по 26 декабря/, name(prepared.ANNA)]],
      [EGGS, [shownMissing('12', 'piece'), shownFound('144'), /с 12 по 26 декабря/]],
      [OIL, [shownMissing('1.25', 'l'), shownFound('812.5'), /с начала уч[её]та,? 1 декабря/i, /Константин Константинопольский/]],
      [NAPKINS, [shownMissing('100', 'piece'), shownFound('30')]],
    ] as const;
    for (const [item, patterns] of rows) {
      const row = await pages.waitForBlock([name(item.name), ...patterns]);
      for (const [other] of rows) if (other !== item) expect.soft(row.text, `the row of «${item.name}» alone`).not.toMatch(name(other.name));
      await expect(pages.checkbox(item)).toBeVisible();
      await expect(pages.checkbox(item)).not.toBeChecked();
      await expect(pages.resultLink(item.countId)).toHaveText(OPEN_RESULT);
    }
    const parts = [await pages.textBetween(PIZZA_WAREHOUSE, SUSHI_WAREHOUSE), await pages.textBetween(SUSHI_WAREHOUSE, COMMON_WAREHOUSE), await pages.textBetween(COMMON_WAREHOUSE)];
    for (const [index, items] of [[FLOUR, SAUCE, CHICKEN_SHORTAGE, EGGS], [OIL, SAFFRON], [NAPKINS]].entries()) {
      const places = items.map((item) => parts[index]?.indexOf(item.name) ?? -1);
      expect(places.every((place) => place >= 0), `everything of warehouse ${index + 1} stands there`).toBe(true);
      expect(places, 'the largest first').toEqual(places.toSorted((one, other) => one - other));
    }
    await pages.expectText(name(PIZZA_VENUE));
    await pages.expectText(name(SUSHI_VENUE));
    await pages.expectNoText(NOT_FOR_PEOPLE);
    await expect(page.getByRole('banner').getByRole('link', { name: 'Утро', exact: true }), 'it belongs to the morning').toHaveAttribute('aria-current', /page|true/);
    await expect(page).toHaveTitle(/недостач/i);
  });

  test('two hints and no more: too much at the count before, and another quantity than the reviewed one', async ({ page, pageLine, stock }) => {
    const pages = await openList(page, pageLine, stock);
    const flour = await pages.waitForBlock([name(FLOUR.name), shownPreviousSurplus('28')]);
    expect(flour.text).not.toMatch(name(SAUCE.name));
    const sauce = await pages.waitForBlock([name(SAUCE.name), shownReviewedBefore('0.8')]);
    expect(sauce.text).not.toMatch(name(FLOUR.name));
    const text = await pages.text();
    expect(text.match(new RegExp(shownPreviousSurplus('28').source, 'gi')), 'only where it is true').toHaveLength(1);
    expect(text.match(/после разбора измени/gi)).toHaveLength(1);
    expect(text).not.toMatch(REASONS);
    expect(text, 'the overspend is another matter and has nothing to do here').not.toMatch(/(из-за|причин)[^.]{0,60}переплат|переплат[^.]{0,60}(из-за|причин)/i);
  });

  test('without a hint in the answer there is none on the page', async ({ page, pageLine, stock }) => {
    const pages = await openList(page, pageLine, stock, OF_S59);
    await pages.expectText(shownMissing('0.8'));
    await pages.expectNoText(/ошиб(лись|ся)/i);
    await pages.expectNoText(/после разбора измен/i);
  });

  test('less than can be shown is not nothing', async ({ page, pageLine, stock }) => {
    const pages = await openList(page, pageLine, stock, only(SAFFRON));
    const row = await pages.waitForBlock([/Шафран/, /меньше 0,001 кг/, /меньше копейки/i]);
    expect(row.text).not.toMatch(ZERO);
  });

  test('worth nothing: the quantity without money, and no sum of a warehouse in which nothing has any', async ({ page, pageLine, stock }) => {
    const pages = await openList(page, pageLine, stock, { ...SEVEN, warehouses: [...only(CHICKEN_SHORTAGE).warehouses, { ...only(FREE).warehouses[0], warehouseId: NAPKINS.stockItemId, warehouseName: COMMON_WAREHOUSE, venueName: null }] });
    const row = await pages.waitForBlock([name(FREE.name), shownMissing('3', 'piece')]);
    expect(row.text).not.toMatch(/₽|копе/i);
    await pages.expectText(shownFound('282.48'));
    await expect(pages.checkbox(FREE), 'it can be reviewed like any other').toBeEnabled();
    await pages.expectNoText(ZERO);
  });

  test('more than 200 chosen: said in words, nothing is sent, and the choice stays; with one less it goes', async ({ page, pageLine, stock }) => {
    const [first] = TOO_MANY.warehouses[0]?.items ?? [];
    if (!first) throw new Error('There are 201');
    pageLine.answerWith({ 'POST /api/shortage-reviews': { id: first.stockItemId } });
    const pages = await openList(page, pageLine, stock, TOO_MANY);
    await pages.choose(WHO_REVIEWED, prepared.ANNA);
    await pages.expectNoText(MOST_AT_ONCE);
    await pages.chooseAll.click();
    await pages.expectText(shownChosen(201, '201.00'));
    if (await pages.mainButton.isEnabled()) await pages.mainButton.click();
    await pages.expectText(MOST_AT_ONCE);
    expect(pageLine.sent).toEqual([]);
    await pages.expectText(shownChosen(201, '201.00'));

    await pages.checkbox(first).click();
    await pages.expectText(shownChosen(200, '200.00'));
    await pages.mainButton.click();
    await expect.poll(() => pageLine.sent.length).toBe(1);
    expect(pageLine.sent[0]?.body['shortages']).toHaveLength(200);
  });

  test('one, several, all of a warehouse, and none again: the bar says how many and how much', async ({ page, pageLine, stock }) => {
    const pages = await openList(page, pageLine, stock);
    await pages.checkbox(CHICKEN_SHORTAGE).click();
    await pages.expectText(shownChosen(1, '282.48'));
    await pages.checkbox(NAPKINS).click();
    await pages.expectText(shownChosen(2, '312.48'));
    await pages.expectChosen(CHICKEN_SHORTAGE, NAPKINS);
    await pages.checkbox(CHICKEN_SHORTAGE).click();
    await pages.expectText(shownChosen(1, '30.00'));
    await pages.chooseAll.click();
    await pages.expectText(shownChosen(5, '2033.28'));
    await pages.expectChosen(FLOUR, SAUCE, CHICKEN_SHORTAGE, EGGS, NAPKINS);
    await pages.chooseAll.click();
    await pages.expectChosen(NAPKINS);
    await pages.checkbox(NAPKINS).click();
    await pages.expectNoText(/выбрано[^\d]{0,5}[1-9]/i);
  });

  test('it says what the mark means before anybody makes it', async ({ page, pageLine, stock }) => {
    const pages = await openList(page, pageLine, stock);
    await expect(pages.choice(WHO_REVIEWED)).toBeVisible();
    await expect(pages.mainButton).toHaveText(/отметить разобранн/i);
    await pages.expectText(INTO_JOURNAL);
    await pages.expectText(NOTHING_CHANGES);
  });

  test('without a choice nothing is sent, and the page says what is missing', async ({ page, pageLine, stock }) => {
    const pages = await openList(page, pageLine, stock);
    await pages.choose(WHO_REVIEWED, prepared.ANNA);
    if (await pages.mainButton.isEnabled()) await pages.mainButton.click();
    await pages.expectText(NOTHING_CHOSEN);
    expect(pageLine.sent).toEqual([]);
  });

  test('without a person nothing is sent, the page says what is missing, and the choice stays', async ({ page, pageLine, stock }) => {
    const pages = await openList(page, pageLine, stock);
    await pages.checkbox(EGGS).click();
    if (await pages.mainButton.isEnabled()) await pages.mainButton.click();
    await pages.expectText(/выберите[^.]{0,40}(себя|кто|человек|сотрудник)|кто разобрал[^.]{0,40}выберите/i);
    expect(pageLine.sent).toEqual([]);
    await pages.expectChosen(EGGS);
  });

  test('nothing is missing, and nobody has ever counted', async ({ page, pageLine, stock }) => {
    const pages = await openList(page, pageLine, stock, NOTHING_OPEN);
    await pages.expectText(NOTHING_LEFT);
    await expect(pages.mainButton, 'there is nothing to be marked').toHaveCount(0);
    await pages.expectNoText(ZERO);
    pageLine.answerWith({ [SHORTAGES]: NOBODY_COUNTED });
    await pages.openShortages();
    await pages.expectText(NEVER_COUNTED);
    await expect(pages.wayToCount).toBeVisible();
    await expect(pages.mainButton).toHaveCount(0);
    await pages.expectNoText(ALL_REVIEWED);
  });

  test('what comes while somebody chooses changes neither the choice nor what was typed', async ({ page, pageLine, stock }) => {
    const pages = await openList(page, pageLine, stock, only(CHICKEN_SHORTAGE, EGGS));
    await pages.choose(WHO_REVIEWED, prepared.OLGA);
    await pages.checkbox(EGGS).click();
    pageLine.answerWith({ [SHORTAGES]: SEVEN });
    await pages.expectText(name(FLOUR.name), PAGE_UPDATE_TIMEOUT_MS);
    await pages.expectChosen(EGGS);
    await pages.expectText(shownChosen(1, '144.00'));
    expect(await pages.chosen(WHO_REVIEWED)).toContain(prepared.OLGA);
  });
});

test.describe('the states of the page', () => {
  const content = [name(CHICKEN_SHORTAGE.name), shownFound('282.48')];

  test('it says that it is loading, and then shows what has come', async ({ page, pageLine, stock }) => {
    pageLine.answerWith(FULL);
    const release = pageLine.hold();
    const pages = await pagesOf(stock, page);
    await pages.openShortages();
    await pages.expectText(LOADING);
    for (const claim of [NO_SHORTAGES, NEVER_COUNTED, ALL_REVIEWED, /₽/, /не отвечает|недоступн|ошибк/i]) await pages.expectNoText(claim);
    release();
    await pages.waitForBlock(content, PAGE_UPDATE_TIMEOUT_MS);
    await pages.expectNoText(/загружа/i);
  });

  for (const [trouble, text] of [['server silent', SERVER_SILENT], ['proxy answers', SERVER_SILENT], ['database down', DATABASE_DOWN]] as const) {
    test(`${trouble}: the page says so, gives advice and recovers`, async ({ page, pageLine, stock }) => {
      pageLine.answerWith(FULL);
      pageLine.breakFor('questions', trouble);
      const pages = await pagesOf(stock, page);
      await pages.openShortages();
      await pages.expectText(text);
      expect(await pages.text()).toMatch(ADVICE);
      for (const claim of [NO_SHORTAGES, NEVER_COUNTED, ALL_REVIEWED, /₽/]) await pages.expectNoText(claim);
      pageLine.repair();
      await pages.waitForBlock(content, PAGE_UPDATE_TIMEOUT_MS);
      await pages.expectNoText(text);
    });
  }

  test('a trouble that comes later is told above, and the list and the choice stay', async ({ page, pageLine, stock }) => {
    const pages = await openList(page, pageLine, stock);
    await pages.waitForBlock(content);
    await pages.checkbox(EGGS).click();
    pageLine.breakFor('questions', 'server silent');
    await pages.expectText(SERVER_SILENT, PAGE_UPDATE_TIMEOUT_MS + 10_000);
    await pages.waitForBlock(content);
    await pages.expectChosen(EGGS);
  });
});

test('the journal: who has reviewed what, how much of it, and where', async ({ page, pageLine, stock }) => {
  pageLine.answerWith(FULL);
  const pages = await pagesOf(stock, page);
  await pages.open('journal');
  const entry = await pages.waitForBlock([/разобрали недостач/i, name(prepared.OLGA), /13:15/, name(CHICKEN_SHORTAGE.name), shownQuantity('0.8'), shownFound('282.48'), name(PIZZA_WAREHOUSE), name(OIL.name), shownQuantity('1.25', 'l'), shownFound('812.5'), name(SUSHI_WAREHOUSE)]);
  expect(entry.text).not.toMatch(NOT_FOR_PEOPLE);
  expect(entry.text).not.toMatch(REASONS);
  expect(entry.text).not.toMatch(OVERSPEND);
  await expect(pages.main.getByRole('link', { name: /исправить цену/i }), 'there is nothing to be corrected').toHaveCount(0);
});

test.describe('S51: phone, contrast and themes', () => {
  test.use({ viewport: { width: PHONE_WIDTH, height: 640 }, isMobile: true, hasTouch: true, contextOptions: { reducedMotion: 'reduce' } });

  interface View {
    readonly open: (pages: ShortagesPages) => Promise<void>;
    readonly answers?: Readonly<Record<string, unknown>>;
    readonly prepare?: (line: PageLine, page: Page) => unknown;
    readonly act?: (pages: ShortagesPages) => Promise<unknown>;
    readonly landmark: RegExp;
  }
  const morning = (pages: ShortagesPages) => pages.openMorning();
  const list = (pages: ShortagesPages) => pages.openShortages();
  const views: Readonly<Record<string, View>> = {
    'the morning with seven shortages': { open: morning, landmark: shownFound('2845.79') },
    'the morning with both losses': { open: morning, answers: prepared.BOTH_LOSSES, landmark: shownFound('282.48') },
    'the morning with large sums': { open: morning, answers: { [SHORTAGES]: prepared.LARGE }, landmark: /99 999 999,99 ₽/ },
    'the morning without a shortage': { open: morning, answers: { [SHORTAGES]: NOTHING_OPEN }, landmark: NO_SHORTAGES },
    'the morning without a count': { open: morning, answers: { [SHORTAGES]: NOBODY_COUNTED }, landmark: NEVER_COUNTED },
    'the morning whose card fails': { open: morning, prepare: (_line, page) => onlyShortages(page, 'database down'), landmark: CARD_FAILS },
    'the list': { open: list, landmark: name(NAPKINS.name) },
    'the list with a choice': { open: list, act: (pages) => pages.chooseAll.click(), landmark: shownChosen(4, '2003.28') },
    'the list with a mistake': { open: list, act: (pages) => pages.mainButton.click({ timeout: 3_000 }).catch(() => undefined), landmark: name(NAPKINS.name) },
    'the list with large numbers': { open: list, answers: { [SHORTAGES]: prepared.LARGE }, landmark: /123 456,789 л/ },
    'the list that is empty': { open: list, answers: { [SHORTAGES]: NOTHING_OPEN }, landmark: /недостач/i },
    'the list that nobody has begun': { open: list, answers: { [SHORTAGES]: NOBODY_COUNTED }, landmark: NEVER_COUNTED },
    'the list on its way': { open: list, prepare: (line) => line.hold(), landmark: LOADING },
    'the list without a server': { open: list, prepare: (line) => line.breakFor('questions', 'server silent'), landmark: SERVER_SILENT },
    'the journal with a review': { open: (pages) => pages.open('journal'), landmark: /разобрали недостач/i },
  };

  for (const [what, { open, answers = {}, prepare, act, landmark }] of Object.entries(views)) {
    test(`readable at ${PHONE_WIDTH} px in both themes: ${what}`, async ({ page, pageLine, stock }) => {
      pageLine.answerWith({ ...FULL, ...answers });
      await prepare?.(pageLine, page);
      const pages = await pagesOf(stock, page);
      await open(pages);
      if (act) await pages.expectText(name(NAPKINS.name));
      await act?.(pages);
      await pages.expectText(landmark);
      const width = await measureWidth(page);
      expect.soft(width.viewportWidth, 'the page must use the width of the phone').toBe(PHONE_WIDTH);
      expect.soft(width.contentWidth, 'no horizontal scroll').toBeLessThanOrEqual(PHONE_WIDTH);
      expect.soft(width.cutTexts, 'no text outside of the screen').toEqual([]);
      expect.soft(await findSmallButtons(page), 'buttons smaller than 44x44').toEqual([]);
      for (const link of await page.locator(`main a[href="/${SHORTAGES_ADDRESS}"], main a[href^="/stock/count"]`).all()) expect.soft((await link.boundingBox())?.height ?? 0, 'the height of a link').toBeGreaterThanOrEqual(MIN_BUTTON_SIZE);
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
    for (const text of [CHICKEN_SHORTAGE.name, '0,8', '282,48', '26 декабря']) {
      await pages.tapOn(CHICKEN_SHORTAGE, text);
      isChosen = !isChosen;
      if (isChosen) await expect(pages.checkbox(CHICKEN_SHORTAGE), `a thumb on «${text}»`).toBeChecked();
      else await expect(pages.checkbox(CHICKEN_SHORTAGE), `a thumb on «${text}»`).not.toBeChecked();
    }
    for (const item of [FLOUR, EGGS, NAPKINS]) {
      const { row } = await pages.placeIn(item, item.name);
      expect.soft(row.height, `the row of «${item.name}»`).toBeGreaterThanOrEqual(MIN_BUTTON_SIZE);
      expect.soft(row.width).toBeGreaterThanOrEqual(MIN_BUTTON_SIZE);
    }
    await pages.tapOn(CHICKEN_SHORTAGE, CHICKEN_SHORTAGE.name);
    await pages.expectText(shownChosen(1, '282.48'));
    for (const to of [0, 100_000]) {
      await page.evaluate((top) => window.scrollTo(0, top), to);
      await expect(pages.mainButton, 'the thumb finds the button at both ends of the list').toBeInViewport({ ratio: 1 });
      const box = await pages.mainButton.boundingBox();
      expect((box?.y ?? 0) + (box?.height ?? 0)).toBeGreaterThan(520);
    }
  });

  test('a tap on «Открыть итог» opens the count and chooses nothing', async ({ page, pageLine, stock }) => {
    const pages = await openList(page, pageLine, stock);
    await pages.resultLink(NAPKINS.countId).tap();
    await expect(page).toHaveURL(new RegExp(`/stock/count/${NAPKINS.countId}$`));
    await page.goBack();
    await expect(pages.shortagesHeading).toBeVisible();
    await pages.expectText(name(NAPKINS.name));
    await pages.expectChosen();
  });

  test('«Посмотреть» can be hit, and the list leads back to the morning', async ({ page, pageLine, stock }) => {
    pageLine.answerWith(FULL);
    const pages = await pagesOf(stock, page);
    await pages.openMorning();
    await pages.expectText(shownFound('2845.79'));
    await expect(pages.wayToShortages).toHaveText(LOOK_AT_ALL);
    await pages.wayToShortages.tap();
    await expect(pages.shortagesHeading).toBeVisible();
    await page.getByRole('banner').getByRole('link', { name: 'Утро', exact: true }).tap();
    await pages.expectText(OVERSPENT);
    await pages.expectText(MOST);
  });
});
