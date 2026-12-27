import type { Page } from '@playwright/test';

import { DATABASE_DOWN, LOADING, SERVER_SILENT } from '../../support/app-page.js';
import type { MissingItem, MorningVenue } from '../../support/morning-api.js';
import {
  CHANGE_TARGET,
  DEARER,
  GUESSED,
  LOOK,
  MorningPages,
  MOST,
  NO_SHIFTS,
  NO_TILL,
  NOT_FOR_PEOPLE,
  OF_NOBODY,
  NOT_KNOWN_HERE,
  ONLY_KNOWN,
  OVERSPENT,
  REVENUE_INCOMPLETE,
  SAVED,
  SET_TARGET,
  shownChange,
  shownDeviation,
  shownFormula,
  shownKopecks,
  shownPercent,
  shownTarget,
  shownWeekday,
  STILL_OPEN,
  TELL_SOMEBODY,
  ZERO,
} from '../../support/morning-pages.js';
import type { PageLine } from '../../support/page-line.js';
import * as prepared from '../../support/prepared-morning.js';
import { findSmallButtons, measureBackgroundBrightness, measureTextContrast, measureWidth, MIN_CONTRAST, PHONE_WIDTH } from '../../support/readability.js';
import { CALCULATING, PARTIAL, shownFoodCost, shownSum } from '../../support/sales-pages.js';
import { expect, test } from '../../support/sales-system.js';
import { shownDay } from '../../support/shifts-page.js';
import { ADVICE, PAGE_UPDATE_TIMEOUT_MS } from '../../support/status-page.js';
import { shownQuantity, WHO } from '../../support/stock-pages.js';
import type { StockSystem } from '../../support/stock-system.js';

/** Every state of the pages of this ticket (S50), what is missing in words, and how it looks (S51). The answers are put together here. */
test.describe.configure({ mode: 'default', timeout: 60_000 });
test.use({ timezoneId: 'Europe/Moscow' });

const { DAY, DEAR, DEAR_ID, FULL, LONG_ID, LONG_VENUE, S5, THRIFTY, THRIFTY_ID } = prepared;
const DAY_ADDRESS = `/api/venues/${DEAR_ID}/days/${DAY}`;
/** A venue of group M, which the server knows. */
const PIZZA_ID = '019b7000-0000-7000-8000-000000000301';
const NO_TROUBLE = /не отвечает|недоступн|ошибк/i;
const COLOR_SCHEMES = ['light', 'dark'] as const;
const RELOADED = { ...FULL, '/api/morning': prepared.morningOfOne(S5, { causes: [prepared.DEARER_CHICKEN] }) };

function pagesOf(stock: StockSystem, page: Page): MorningPages {
  return new MorningPages(page, stock.system.webUrl);
}

/** Opens the morning of one venue with these figures. */
async function openWith(page: Page, pageLine: PageLine, stock: StockSystem, morning: object, more: Readonly<Record<string, unknown>> = {}): Promise<MorningPages> {
  pageLine.answerWith({ ...FULL, '/api/morning': morning, ...more });
  const pages = pagesOf(stock, page);
  await pages.openMorning();
  return pages;
}

const name = (text: string) => new RegExp(text.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`));

const ADDRESSES = {
  'the morning': { open: (pages: MorningPages) => pages.openMorning(), content: [OVERSPENT, shownKopecks('1175.3')], later: [name(THRIFTY)] },
  'the day of a venue': { open: (pages: MorningPages) => pages.openVenueDay(DEAR_ID, DAY), content: [/Салат «Цезарь»/, shownSum('4500')], later: [/Куриное филе/, shownFormula('619.655', '13', '4500', '34.655')] },
  'the plan': { open: (pages: MorningPages) => pages.openPlan(DEAR_ID), content: [name(DEAR)], later: [shownPercent('13')] },
} as const;

test.describe('states', () => {
  for (const [what, { open, content, later }] of Object.entries(ADDRESSES)) {
    const expectContent = async (pages: MorningPages): Promise<void> => {
      await pages.waitForBlock(content, PAGE_UPDATE_TIMEOUT_MS);
      for (const text of later) await pages.expectText(text);
    };

    test(`${what}: says that it is loading, and then shows what has come`, async ({ page, pageLine, stock }) => {
      pageLine.answerWith(FULL);
      const release = pageLine.hold();
      const pages = pagesOf(stock, page);
      await open(pages);
      await pages.expectText(LOADING);
      const loading = await pages.text();
      expect(loading).not.toMatch(NO_TROUBLE);
      expect(loading, 'nobody knows yet whether there is anything').not.toMatch(/group:create|не было|нет касс|задайте|\d ?(₽|%)/i);
      release();
      await expectContent(pages);
      await pages.expectNoText(/загружа/i);
      await pages.expectNoText(NO_TROUBLE);
    });

    for (const [trouble, text] of [['server silent', SERVER_SILENT], ['proxy answers', SERVER_SILENT], ['database down', DATABASE_DOWN]] as const) {
      test(`${what}: ${trouble}, the page says so, gives advice and recovers`, async ({ page, pageLine, stock }) => {
        pageLine.answerWith(FULL);
        pageLine.breakFor('questions', trouble);
        const pages = pagesOf(stock, page);
        await open(pages);
        await pages.expectText(text);
        expect(await pages.text()).toMatch(ADVICE);
        await pages.expectNoText(/group:create|не было|нет касс|задайте|\d ?(₽|%)/i);
        pageLine.repair();
        const again = pages.main.getByRole('button', { name: /повтор|обнов|ещё раз/i });
        if (await again.isVisible()) await again.click();
        await expectContent(pages);
        await pages.expectNoText(text);
      });
    }
  }

  for (const what of ['the morning', 'the day of a venue'] as const) {
    test(`${what}: a trouble that comes later is told above, and what was there stays`, async ({ page, pageLine, stock }) => {
      pageLine.answerWith(FULL);
      const pages = pagesOf(stock, page);
      const { open, content } = ADDRESSES[what];
      await open(pages);
      await pages.waitForBlock(content, PAGE_UPDATE_TIMEOUT_MS);
      pageLine.breakFor('questions', 'server silent');
      await pages.expectText(SERVER_SILENT, PAGE_UPDATE_TIMEOUT_MS + 10_000);
      await pages.waitForBlock(content);
    });
  }

  test('an unknown venue and a day that is none: the page says so and leads back', async ({ page, stock }) => {
    const pages = pagesOf(stock, page);
    for (const [id, day] of [['01990000-0000-4000-8000-00000000dead', DAY], [DEAR_ID, '2026-02-30'], ['здесь', DAY], [PIZZA_ID, '0001-01-02'], [PIZZA_ID, '1999-12-31'], [PIZZA_ID, '9999-12-31']] as const) {
      await pages.openVenueDay(id, day);
      await pages.expectText(/нет такого (заведения|дня)|так(ого|ой) (заведения|дня|страницы) нет|не найден|не знает/i);
      expect(await pages.text()).toMatch(ADVICE);
      await pages.expectNoText(NO_TROUBLE);
      await pages.expectNoText(/₽|%/);
      await expect(pages.main.locator('a[href="/"]').first()).toBeVisible();
    }
  });
});

test.describe('the morning in words and numbers', () => {
  test('three venues: the sum, which one most and why, and the way there', async ({ page, pageLine, stock }) => {
    const pages = await openWith(page, pageLine, stock, prepared.THREE);
    await pages.expectHeading(/вчера/i);
    await pages.expectHeading(shownDay(DAY));
    const bright = await pages.waitForBlock([OVERSPENT, shownKopecks('1175.3'), name(DEAR), shownKopecks('1039.5'), DEARER]);
    expect(bright.text).toMatch(MOST);
    // Two of three causes at most, each with its money.
    expect(bright.text).toMatch(/Куриное филе[^.]{0,30}412,34 ₽/);
    expect(bright.text, 'at most two are named').not.toMatch(/Соус «Цезарь»/);
    expect(bright.text).not.toMatch(GUESSED);
    await expect(pages.action(LOOK).first()).toBeVisible();
    await pages.action(LOOK).first().click();
    await expect(page).toHaveURL(`${stock.system.webUrl}venues/${DEAR_ID}/${DAY}`);
  });

  test('every venue has its row with the city and all of its figures, and the row leads to the day', async ({ page, pageLine, stock }) => {
    const pages = await openWith(page, pageLine, stock, prepared.THREE);
    const rows = [
      [DEAR_ID, [name(DEAR), /Приозёрск/, shownSum('54700'), shownFoodCost('14.9'), shownKopecks('1039.5')], '1.9'],
      [LONG_ID, [/Семейное кафе/, /Приозёрск/, shownSum('92400'), shownFoodCost('13.4'), shownKopecks('370.3')], '0.4'],
      [THRIFTY_ID, [name(THRIFTY), /Верхнеприозёрск/, shownSum('38950.50'), shownFoodCost('12.4'), shownKopecks('234.5')], '-0.6'],
    ] as const;
    for (const [id, patterns, deviation] of rows) {
      const block = await pages.waitForBlock(patterns);
      expect(block.text, 'the deviation too, with its sign').toMatch(new RegExp(`${deviation.startsWith('-') ? '[-−–]' : '\\+'} ?${deviation.replace('-', '').replace('.', ',')}(?!\\d)`));
      const others = rows.filter(([other]) => other !== id).map(([, [first]]) => first);
      for (const other of others) expect(block.text, 'only this venue').not.toMatch(other);
      await expect(pages.venueLink(id, DAY).last()).toBeVisible();
    }
    await pages.waitForBlock([name(THRIFTY), /[-−–] ?234,50 ₽|меньше[^\d]{0,12}234,50 ₽/i]);
    await pages.venueLink(LONG_ID, DAY).last().click();
    await expect(page).toHaveURL(`${stock.system.webUrl}venues/${LONG_ID}/${DAY}`);
  });

  test('one venue only: it is not «the most» of anything', async ({ page, pageLine, stock }) => {
    const pages = await openWith(page, pageLine, stock, prepared.morningOfOne(S5, { causes: [prepared.DEARER_CHICKEN] }));
    await pages.waitForBlock([OVERSPENT, shownKopecks('34.655'), DEARER, /Куриное филе[^.]{0,30}19,66 ₽/]);
    await pages.expectNoText(MOST);
  });

  test('without a calculated cause nothing is said about a reason', async ({ page, pageLine, stock }) => {
    const pages = await openWith(page, pageLine, stock, prepared.morningOfOne(S5));
    await pages.waitForBlock([OVERSPENT, shownKopecks('34.655')]);
    for (const guess of [DEARER, GUESSED, /причин/i]) await pages.expectNoText(guess);
  });

  test('less than planned is a good word and no minus of an overspend', async ({ page, pageLine, stock }) => {
    const pages = await openWith(page, pageLine, stock, prepared.morningOfOne(prepared.SAVING));
    const bright = await pages.waitForBlock([SAVED, new RegExp(`меньше плана на[^\\d]{0,5}${shownKopecks('24.31').source}`, 'i')]);
    expect(bright.text).not.toMatch(OVERSPENT);
    expect(bright.text).not.toMatch(/экономи/i);
    await pages.waitForBlock([/фудкост/i, shownFoodCost('12.5'), shownTarget('13'), shownDeviation('-0.5')]);
  });

  test('the revenue is compared with the same weekday a week before, with receipts and an average one', async ({ page, pageLine, stock }) => {
    const pages = await openWith(page, pageLine, stock, prepared.morningOfOne(S5));
    const card = await pages.waitForBlock([/выручка/i, shownSum('4500'), shownWeekday(prepared.COMPARED_DAY), shownSum('3600'), shownChange('25'), /10 чеков/, /средний чек[^\d]{0,5}450 ₽/i]);
    expect(card.text).not.toMatch(NOT_FOR_PEOPLE);
    pageLine.answerWith({ '/api/morning': prepared.morningOfOne({ ...S5, comparedRevenue: '6000' }) });
    await pages.expectText(shownChange('-25'), PAGE_UPDATE_TIMEOUT_MS);
    pageLine.answerWith({ '/api/morning': prepared.morningOfOne({ ...S5, comparedRevenue: null }) });
    const without = await pages.waitForBlock([/выручка/i, shownSum('4500'), shownWeekday(prepared.COMPARED_DAY), /не было|нет|не работал/i], PAGE_UPDATE_TIMEOUT_MS);
    expect(without.text, 'nothing to compare with, so no percentage').not.toMatch(/%/);
    pageLine.answerWith({ '/api/morning': prepared.morningOfOne({ ...S5, comparedRevenue: '0' }) });
    await expect.poll(async () => (await pages.text()).match(/выручка.{0,160}/i)?.[0] ?? '', { timeout: PAGE_UPDATE_TIMEOUT_MS }).not.toMatch(/не было|нет смен/i);
    await pages.expectNoText(/Infinity|∞|NaN/);
  });
});

test.describe('what is missing is told in words, with the next step, and is never a 0', () => {
  interface Missing {
    readonly morning: object;
    readonly more?: Readonly<Record<string, unknown>>;
    readonly words: readonly RegExp[];
    /** Where the next step leads. */
    readonly way?: string;
    readonly strangers?: readonly RegExp[];
  }
  const one = prepared.morningOfOne;
  const unavailable = { state: 'till_unavailable', lastSuccessAt: '2026-12-25T15:20:00.000Z', nextAttemptAt: '2026-12-26T05:05:00.000Z' };
  const CASES: Readonly<Record<string, Missing>> = {
    'no shift yesterday': { morning: one(prepared.NO_SHIFT), words: [NO_SHIFTS], strangers: [OVERSPENT, SAVED, NO_TILL] },
    'no shift yesterday, and one of today': { morning: one(prepared.NO_SHIFT), more: { '/api/shifts': prepared.shiftsReport(prepared.SHIFT_OF_TODAY) }, words: [NO_SHIFTS, /сегодня/i], way: '/shifts', strangers: [OVERSPENT, SAVED] },
    'no till': { morning: one(prepared.NO_SHIFT, { hasTill: false }), words: [NO_TILL], strangers: [OVERSPENT, SAVED] },
    'a till that has not answered': { morning: one(S5, {}, { exchange: unavailable }), words: [/касса/i, /18:20|25 дек/, REVENUE_INCOMPLETE, shownSum('4500')] },
    'a shift that is still open': { morning: one({ ...S5, openShiftCount: 1 }), words: [STILL_OPEN, shownSum('4500')] },
    'costs that are being calculated': { morning: one(prepared.CALCULATING), words: [CALCULATING, shownSum('4500')], strangers: [OVERSPENT, SAVED, PARTIAL, SET_TARGET] },
    'no target': { morning: one(prepared.NO_TARGET, { target: null }), words: [SET_TARGET, shownFoodCost('13.8'), shownSum('4500')], way: `/venues/${DEAR_ID}/plan`, strangers: [OVERSPENT, SAVED, /план[^\d]{0,5}\d/i] },
    'no cost at all: no recipe': { morning: one(prepared.NO_COST, { unknownCosts: [{ problem: 'no_recipe', revenue: '4500', dishNames: ['Паста карбонара'] }] }), words: [/нет рецептур/i, /Паста карбонара/, shownSum('4500')], strangers: [OVERSPENT, SAVED] },
    'no cost at all: nothing was on the stock': { morning: one(prepared.NO_COST, { unknownCosts: [{ problem: 'no_price_yet', revenue: '4500', dishNames: ['Стейк рибай'] }] }), words: [/остат|на складе не было/i, shownSum('4500')], strangers: [OVERSPENT, SAVED] },
    'no cost at all: an unknown dish': { morning: one(prepared.NO_COST, { unknownCosts: [{ problem: 'unmatched', revenue: '4500', dishNames: ['Борщ'] }] }), words: [/не знает блюд/i, /Борщ/], strangers: [OVERSPENT, SAVED] },
    'a food cost of a part of the revenue': {
      morning: one(prepared.INCOMPLETE, { unknownCosts: [prepared.NO_RECIPE] }),
      words: [PARTIAL, shownFoodCost('12.3'), shownSum('520'), /нет рецептур/i, /Паста карбонара/, OVERSPENT, shownKopecks('34.655'), ONLY_KNOWN],
      strangers: [/п\. ?п\./],
    },
    'shifts that belong to nobody': { morning: one(S5, {}, { unassigned: { shiftCount: 2, revenue: '5001.5' } }), words: [shownSum('5001.50'), /не (знает|относ|входит|вошл|учтен|принадлеж|привязан)|ни к одному|неизвестно/i, OVERSPENT] },
    'a target that is not there, and a cost neither': { morning: one({ ...prepared.NO_COST }, { target: null, unknownCosts: [{ problem: 'no_recipe', revenue: '4500', dishNames: ['Борщ'] }] }), words: [/нет рецептур/i, shownSum('4500')], strangers: [OVERSPENT, SAVED] },
  };
  for (const [what, { morning, more, words, way, strangers = [] }] of Object.entries(CASES)) {
    test(what, async ({ page, pageLine, stock }) => {
      const pages = await openWith(page, pageLine, stock, morning, more);
      for (const word of words) await pages.expectText(word);
      const text = await pages.text();
      expect.soft(text, 'nothing is 0 that is only unknown').not.toMatch(ZERO);
      expect.soft(text).not.toMatch(NOT_FOR_PEOPLE);
      expect.soft(text).not.toMatch(NOT_KNOWN_HERE);
      for (const stranger of strangers) expect.soft(text).not.toMatch(stranger);
      if (way !== undefined) await expect(pages.main.locator(`a[href="${way}"]`).first()).toBeVisible();
      await test.info().attach(what, { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });
    });
  }

  const LOST = { unassigned: { shiftCount: 2, revenue: '5001.5' } };
  for (const [what, venue] of [['a venue that has not worked', {}], ['a venue without a till', { hasTill: false }]] as const) {
    test(`all sales of yesterday belong to no venue, beside ${what}: that is the news, and not that nobody has worked`, async ({ page, pageLine, stock }) => {
      const pages = await openWith(page, pageLine, stock, one(prepared.NO_SHIFT, venue, LOST));
      await pages.expectText(shownSum('5001.50'));
      const bright = await pages.brightText();
      expect(bright, 'how much').toMatch(shownSum('5001.50'));
      expect(bright, 'what is the matter').toMatch(OF_NOBODY);
      expect(bright, 'whom to tell').toMatch(TELL_SOMEBODY);
      expect(bright).not.toMatch(NO_SHIFTS);
      expect(bright).not.toMatch(NO_TILL);
      const text = await pages.text();
      const sums = text.match(new RegExp(shownSum('5001.50').source, 'g')) ?? [];
      expect(sums.length, 'the sum stands there once or twice').toBeLessThanOrEqual(2);
      for (const stranger of [ZERO, NOT_FOR_PEOPLE, OVERSPENT, SAVED]) expect.soft(text).not.toMatch(stranger);
      await test.info().attach(what, { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });
    });
  }

  test('sales of nobody beside a venue that has worked leave the news as it is', async ({ page, pageLine, stock }) => {
    const pages = await openWith(page, pageLine, stock, one(S5, {}, LOST));
    await pages.expectText(OVERSPENT);
    expect(await pages.brightText()).toMatch(shownKopecks('34.655'));
    await pages.expectText(OF_NOBODY);
  });

  test.describe('what was not on the stock is named with its warehouse, and the way to the form is there', () => {
    const KITCHEN = 'Склад пиццы на Речной';
    const BAR = 'Склад бара';
    const items = (warehouseName: string, ...names: readonly string[]): MissingItem[] => names.map((item, index) => ({ stockItemId: `01990000-0000-7000-8000-00000000${warehouseName.length}${index}0`, name: item, warehouseName }));
    const withMissing = (...missing: readonly MissingItem[]) => one(prepared.NO_COST, { unknownCosts: [{ problem: 'no_price_yet', revenue: '4500', dishNames: ['Салат «Цезарь»'], missing }] });
    const OPENING = 'a[href^="/stock/opening"]';

    test('two items of one warehouse', async ({ page, pageLine, stock }) => {
      const pages = await openWith(page, pageLine, stock, withMissing(...items(KITCHEN, 'Куриное филе', 'Соус «Цезарь»')));
      await pages.expectText(/на складе «Склад пиццы на Речной» не было: Куриное филе, Соус «Цезарь»/i);
      await pages.expectText(/введите [^.]{0,40}начальный остаток/i);
      await pages.expectText(/следующих продаж/i);
      await expect(pages.main.locator(OPENING).first()).toBeVisible();
      await pages.main.locator(OPENING).first().click();
      await expect(pages.heading('stock/opening')).toBeVisible();
    });

    test('several warehouses one after the other, and of many items two and how many more', async ({ page, pageLine, stock }) => {
      const pages = await openWith(page, pageLine, stock, withMissing(...items(KITCHEN, 'Бекон', 'Говядина', 'Каперсы', 'Лимон', 'Маслины'), ...items(BAR, 'Джин', 'Лёд', 'Тоник')));
      await pages.expectText(/на складе «Склад пиццы на Речной» не было: Бекон, Говядина,? и ещё 3(?!\d)/i);
      await pages.expectText(/«Склад бара» не было: Джин, Лёд, Тоник/i);
      await pages.expectNoText(/Каперсы|Маслины/);
      await pages.expectNoText(NOT_FOR_PEOPLE);
    });

    test('a server that does not name them: the words of before, without an empty place', async ({ page, pageLine, stock }) => {
      const pages = await openWith(page, pageLine, stock, one(prepared.NO_COST, { unknownCosts: [{ problem: 'no_price_yet', revenue: '4500', dishNames: ['Стейк рибай'] }] }));
      await pages.expectText(/Стейк рибай/);
      await pages.expectText(/остат/i);
      await pages.expectNoText(/не было: *([.,]|$)|«»/);
      await pages.expectNoText(NOT_FOR_PEOPLE);
    });

    test('on the page of the venue the dish leads there too', async ({ page, pageLine, stock }) => {
      const dish = { ...prepared.PASTA_DISH, problem: 'no_price_yet' as const, missing: [{ stockItemId: '01990000-0000-7000-8000-000000000999', name: 'Сливки 33%' }] };
      pageLine.answerWith({ ...RELOADED, [DAY_ADDRESS]: { ...prepared.INCOMPLETE_VENUE_DAY, dishes: [prepared.CAESAR_DISH, dish] } });
      const pages = pagesOf(stock, page);
      await pages.openVenueDay(DEAR_ID, DAY);
      await pages.waitForBlock([/Паста карбонара/, /не было на складе: Сливки 33%/i]);
      await expect(pages.main.locator(OPENING)).toHaveCount(1);
    });
  });

  for (const [what, figures] of [['nobody knows a cost', prepared.NO_COST], ['the costs are being calculated', prepared.CALCULATING]] as const) {
    test(`the plan stands there although ${what}, on the morning screen and on the page of the venue`, async ({ page, pageLine, stock }) => {
      const pages = await openWith(page, pageLine, stock, one(figures), { [DAY_ADDRESS]: { ...prepared.S5_DAY, ...figures, causes: [], items: [] } });
      const card = await pages.waitForBlock([/фудкост/i, shownTarget('13')]);
      expect(card.text, 'in the card of the food cost').not.toMatch(/выручка \d/i);
      await pages.expectNoText(SET_TARGET);
      await pages.openVenueDay(DEAR_ID, DAY);
      await pages.expectText(shownTarget('13'));
      await pages.expectNoText(ZERO);
    });
  }

  test('a group without a venue says how to begin', async ({ page, pageLine, stock }) => {
    const pages = await openWith(page, pageLine, stock, prepared.morningOf([], { ...prepared.NO_SHIFT, target: null }));
    await pages.expectText(/pnpm group:create M/);
    await pages.expectNoText(ZERO);
    await pages.expectNoText(NO_SHIFTS);
  });

  test('one group where every venue lacks something else: every row says its own', async ({ page, pageLine, stock }) => {
    const pages = await openWith(page, pageLine, stock, prepared.MISSING);
    const rows: readonly (readonly [string, readonly RegExp[]])[] = [
      [DEAR, [PARTIAL, shownSum('5020'), shownFoodCost('12.3'), shownKopecks('34.655')]],
      ['Без плана', [shownSum('4500'), shownFoodCost('13.8'), /план/i]],
      ['Ещё считается', [shownSum('4500'), CALCULATING]],
      ['Без рецептур', [shownSum('4500'), /рецептур|себестоимост/i]],
      ['Выходной', [/не было|не работал|нет смен/i]],
      ['Без кассы', [/касс/i]],
    ];
    for (const [venue, patterns] of rows) {
      const block = await pages.waitForBlock([name(venue), ...patterns]);
      expect.soft(block.text, venue).not.toMatch(ZERO);
      for (const [other] of rows) if (other !== venue) expect.soft(block.text, `the row of «${venue}» alone`).not.toMatch(name(other));
    }
    const text = await pages.text();
    expect(text, 'the whole group waits for the costs').toMatch(CALCULATING);
    expect(text).not.toMatch(OVERSPENT);
    expect(text).toMatch(shownSum('18520'));
    expect(text).toMatch(shownSum('5001.50'));
  });

  test('a target that is missing in one of several venues: the others are still told', async ({ page, pageLine, stock }) => {
    const bare: MorningVenue = prepared.venueWith(prepared.NO_TARGET, { id: THRIFTY_ID, name: THRIFTY, target: null });
    const both = prepared.morningOf([prepared.venueWith(S5), bare], { ...S5, shiftCount: 2, receiptCount: 20, revenue: '9000', cost: '1239.3103448276', deviation: null, target: null });
    const pages = await openWith(page, pageLine, stock, both);
    await pages.waitForBlock([OVERSPENT, shownKopecks('34.655')]);
    await expect(pages.main.locator(`a[href="/venues/${THRIFTY_ID}/plan"]`).first()).toBeVisible();
    await pages.expectNoText(ZERO);
  });
});

test.describe('the day of a venue in words and numbers', () => {
  async function openDay(page: Page, pageLine: PageLine, stock: StockSystem, answer: object): Promise<MorningPages> {
    pageLine.answerWith({ ...RELOADED, [DAY_ADDRESS]: answer });
    const pages = pagesOf(stock, page);
    await pages.openVenueDay(DEAR_ID, DAY);
    return pages;
  }

  test('figures, one sentence that explains the sum, dishes, items and shifts', async ({ page, pageLine, stock }) => {
    const pages = await openDay(page, pageLine, stock, prepared.S5_DAY);
    await pages.expectHeading(name(DEAR));
    await pages.expectText(shownDay(DAY));
    await pages.expectText(shownFormula('619.655', '13', '4500', '34.655'));
    await pages.expectText(shownDeviation('0.8'));
    await pages.waitForBlock([DEARER, /Куриное филе[^.]{0,30}19,66 ₽/]);
    for (const part of [/блюда/i, /продукты/i, /смены/i]) await expect(pages.part(part)).toBeVisible();
    await expect(pages.action(CHANGE_TARGET).first()).toBeVisible();
    await expect(pages.shiftLink(prepared.SHIFT_ID)).toBeVisible();

    const caesar = await pages.waitForBlock([/Салат «Цезарь»/, /10 порц/i, shownSum('4500')]);
    expect(caesar.text).toMatch(shownFoodCost('13.8'));
    await pages.reveal(/19:15/);
    await pages.waitForBlock([/19:15/, /110(?!\d)/, shownSum('450'), /61,97 ₽/]);
    expect(pageLine.asked.some((address) => address.includes('/sales?') && address.includes('dishCode=1') && address.includes('dishName=')), 'asked only when the dish was opened').toBe(true);

    await pages.reveal(/9,5 кг/);
    await pages.waitForBlock([/при[её]мка/i, /24 дек/, /14:05/, /Анна Волкова/, shownQuantity('9.5'), /(?<![\d,])360 ₽/]);
    await pages.reveal(/Пётр Лебедев/);
    const cooking = await pages.waitForBlock([/приготов/i, /Пётр Лебедев/, shownQuantity('2'), /Масло оливковое/, shownQuantity('1.2', 'l')]);
    expect(cooking.text, 'nobody has written a price').not.toMatch(/₽/);
    await pages.expectText(/(ещё|более) ранн|раньше были|и другие|не все|ещё документ/i);
    const text = await pages.text();
    expect(text).not.toMatch(NOT_KNOWN_HERE);
    expect(text).not.toMatch(NOT_FOR_PEOPLE);
    expect(text).not.toMatch(GUESSED);
  });

  test('nobody asks for sales that nobody has opened', async ({ page, pageLine, stock }) => {
    const pages = await openDay(page, pageLine, stock, prepared.S5_DAY);
    await pages.expectText(/Салат «Цезарь»/);
    expect(pageLine.asked.filter((address) => address.includes('/sales'))).toEqual([]);
  });

  test('less than planned: the sentence adds up below zero too', async ({ page, pageLine, stock }) => {
    const pages = await openDay(page, pageLine, stock, { ...prepared.S5_DAY, ...prepared.SAVING, causes: [], dishes: [{ ...prepared.CAESAR_DISH, cost: '560.689655172', foodCost: '12.5', overspend: '-24.310344828' }] });
    await pages.expectText(shownFormula('560.6897', '13', '4500', '-24.3103'));
    await pages.expectText(shownDeviation('-0.5'));
    await pages.expectNoText(DEARER);
  });

  test('a dish without a cost: said there, and the sentence counts only the revenue of the others', async ({ page, pageLine, stock }) => {
    const pages = await openDay(page, pageLine, stock, prepared.INCOMPLETE_VENUE_DAY);
    await pages.expectText(shownFormula('619.655', '13', '4500', '34.655'));
    await pages.expectText(PARTIAL);
    await pages.expectText(ONLY_KNOWN);
    const pasta = await pages.waitForBlock([/Паста карбонара/, shownSum('520'), /нет рецептуры/i]);
    expect(pasta.text).toMatch(ADVICE);
    expect(pasta.text, 'nobody knows its cost').not.toMatch(/%/);
    await pages.expectNoText(/п\. ?п\./);
    await pages.expectNoText(ZERO);
  });

  test('no shift, no target and costs on their way are told in words here too', async ({ page, pageLine, stock }) => {
    const pages = await openDay(page, pageLine, stock, prepared.EMPTY_VENUE_DAY);
    await pages.expectText(/смен[а-яё]* [^.]{0,20}не было|не было (ни одной )?смен|нет смен|не работал/i);
    await pages.expectNoText(ZERO);
    await pages.expectNoText(/₽|=/);

    pageLine.answerWith({ [DAY_ADDRESS]: prepared.CALCULATING_VENUE_DAY });
    await pages.openVenueDay(DEAR_ID, DAY);
    await pages.expectText(CALCULATING);
    await pages.waitForBlock([/выручка/i, shownSum('4500')]);
    await pages.expectNoText(ZERO);

    pageLine.answerWith({ [DAY_ADDRESS]: { ...prepared.S5_DAY, ...prepared.NO_TARGET, target: null, causes: [], dishes: [{ ...prepared.CAESAR_DISH, overspend: null }] } });
    await pages.openVenueDay(DEAR_ID, DAY);
    await pages.expectText(SET_TARGET);
    await expect(pages.main.locator(`a[href="/venues/${DEAR_ID}/plan"]`).first()).toBeVisible();
    await pages.expectText(shownFoodCost('13.8'));
    await pages.expectNoText(ZERO);
  });
});

test.describe('the page of the plan says what becomes of the earlier days', () => {
  for (const [what, target, hasEarlierTarget, expected] of [
    ['no plan yet', null, false, 'follow'],
    ['a first plan that is corrected on the same day', '31', false, 'follow'],
    ['a plan of an earlier day', '31', true, 'stay'],
    ['a server that does not tell, without a plan', null, undefined, 'follow'],
    ['a server that does not tell, with a plan', '31', undefined, 'stay'],
  ] as const) {
    test(what, async ({ page, pageLine, stock }) => {
      const venue = { target, ...(hasEarlierTarget === undefined ? {} : { hasEarlierTarget }) };
      pageLine.answerWith({ ...FULL, '/api/morning': prepared.morningOfOne(target === null ? prepared.NO_TARGET : S5, venue) });
      const pages = pagesOf(stock, page);
      await pages.openPlan(DEAR_ID);
      await expect(pages.target).toBeVisible();
      await pages.expectEarlierDays(expected);
    });
  }
});

test('the journal: a target with the one before it, and the first one without', async ({ page, pageLine, stock }) => {
  pageLine.answerWith(FULL);
  const pages = pagesOf(stock, page);
  await pages.open('journal');
  const second = await pages.waitForBlock([/план фудкоста[^\d]{0,3}13 ?%/i, /было[^\d]{0,5}12 ?%/i, name(DEAR), /Ольга Соколова/, /8:10/]);
  expect(second.text).not.toMatch(/Склад|₽/);
  const first = await pages.waitForBlock([/план фудкоста[^\d]{0,3}12 ?%/i, name(DEAR), /20 дек/]);
  expect(first.text).not.toMatch(/было[^\d]{0,5}\d/i);
  await pages.expectNoText(NOT_FOR_PEOPLE);
});

test.describe('S51: phone, contrast and themes', () => {
  test.use({ viewport: { width: PHONE_WIDTH, height: 740 }, isMobile: true, hasTouch: true, contextOptions: { reducedMotion: 'reduce' } });

  interface View {
    readonly open: (pages: MorningPages) => Promise<void>;
    readonly answers?: Readonly<Record<string, unknown>>;
    readonly prepare?: (line: PageLine) => unknown;
    readonly act?: (pages: MorningPages) => Promise<void>;
    readonly landmark: RegExp;
  }
  const morning = (pages: MorningPages) => pages.openMorning();
  const day = (pages: MorningPages) => pages.openVenueDay(DEAR_ID, DAY);
  const LARGE = prepared.morningOf([prepared.venueWith({ ...S5, revenue: '99999999.99', comparedRevenue: '88888888.88', receiptCount: 123456, cost: '13888888.88', overspend: '8888888.88', foodCost: '113.9', deviation: '100.9' }, { name: LONG_VENUE, causes: [{ ...prepared.DEARER_CHICKEN, name: prepared.LONG_ITEM, contribution: '1200000.5' }] })], { ...S5, revenue: '99999999.99', comparedRevenue: '88888888.88', receiptCount: 123456, cost: '13888888.88', overspend: '8888888.88', foodCost: '113.9', deviation: '100.9', target: '13' });
  const views: Readonly<Record<string, View>> = {
    'the morning of three venues': { open: morning, landmark: name(THRIFTY) },
    'the morning with large sums': { open: morning, answers: { '/api/morning': LARGE }, landmark: /8 888 888,88 ₽/ },
    'the morning where everything is missing': { open: morning, answers: { '/api/morning': prepared.MISSING }, landmark: /Без кассы/ },
    'a cheap morning': { open: morning, answers: { '/api/morning': prepared.morningOfOne(prepared.SAVING) }, landmark: SAVED },
    'an incomplete morning': { open: morning, answers: { '/api/morning': prepared.morningOfOne(prepared.INCOMPLETE, { unknownCosts: [prepared.NO_RECIPE] }) }, landmark: PARTIAL },
    'a morning without a shift': { open: morning, answers: { '/api/morning': prepared.morningOfOne(prepared.NO_SHIFT) }, landmark: NO_SHIFTS },
    'a morning without a target': { open: morning, answers: { '/api/morning': prepared.morningOfOne(prepared.NO_TARGET, { target: null }) }, landmark: SET_TARGET },
    'an empty system': { open: morning, answers: { '/api/morning': prepared.morningOf([], { ...prepared.NO_SHIFT, target: null }) }, landmark: /group:create/ },
    'the morning on its way': { open: morning, prepare: (line) => line.hold(), landmark: LOADING },
    'the morning without a server': { open: morning, prepare: (line) => line.breakFor('questions', 'server silent'), landmark: SERVER_SILENT },
    'the morning without a database': { open: morning, prepare: (line) => line.breakFor('questions', 'database down'), landmark: DATABASE_DOWN },
    'the day of a venue with everything opened': {
      open: day,
      act: async (pages) => {
        await pages.reveal(/19:15/);
        await pages.reveal(/9,5 кг/);
      },
      landmark: /19:15/,
    },
    'the day of a venue with large sums': { open: day, answers: { [DAY_ADDRESS]: prepared.LARGE_VENUE_DAY }, landmark: /99 999 999,99 ₽/ },
    'the day of a venue without a shift': { open: day, answers: { [DAY_ADDRESS]: prepared.EMPTY_VENUE_DAY }, landmark: /не было|нет смен|не работал/i },
    'the day of a venue that is being calculated': { open: day, answers: { [DAY_ADDRESS]: prepared.CALCULATING_VENUE_DAY }, landmark: CALCULATING },
    'the day of a venue without a server': { open: day, prepare: (line) => line.breakFor('questions', 'server silent'), landmark: SERVER_SILENT },
    'the plan': { open: (pages) => pages.openPlan(DEAR_ID), act: async (pages) => pages.choose(WHO, 'Ольга Соколова'), landmark: /план фудкоста/i },
    'the plan with a mistake': {
      open: (pages) => pages.openPlan(DEAR_ID),
      act: async (pages) => {
        await pages.target.fill('130');
        await pages.mainButton.tap();
      },
      landmark: /план фудкоста/i,
    },
    'the journal with targets': { open: (pages) => pages.open('journal'), landmark: /план фудкоста/i },
  };

  for (const [what, { open, answers = {}, prepare, act, landmark }] of Object.entries(views)) {
    test(`readable at ${PHONE_WIDTH} px in both themes: ${what}`, async ({ page, pageLine, stock }) => {
      pageLine.answerWith({ ...FULL, ...answers });
      prepare?.(pageLine);
      const pages = pagesOf(stock, page);
      await open(pages);
      await act?.(pages);
      await pages.expectText(landmark);
      const width = await measureWidth(page);
      expect.soft(width.viewportWidth, 'the page must use the width of the phone').toBe(PHONE_WIDTH);
      expect.soft(width.contentWidth, 'no horizontal scroll').toBeLessThanOrEqual(PHONE_WIDTH);
      expect.soft(width.cutTexts, 'no text outside of the screen').toEqual([]);
      expect.soft(await findSmallButtons(page), 'buttons smaller than 44x44').toEqual([]);
      // The ways to a venue, to its target and to a shift are links, and a thumb has to hit them like buttons.
      for (const link of await page.locator('main a[href*="/venues/"], main a[href^="/shifts"]').all()) expect.soft((await link.boundingBox())?.height ?? 0, 'the height of a link').toBeGreaterThanOrEqual(44);
      for (const colorScheme of COLOR_SCHEMES) {
        await page.emulateMedia({ colorScheme });
        const contrasts = await measureTextContrast(page);
        expect.soft(contrasts.length, 'the page has text to measure').toBeGreaterThan(0);
        expect.soft(contrasts.filter(({ ratio }) => ratio < MIN_CONTRAST), `text with low contrast in the ${colorScheme} theme`).toEqual([]);
        await test.info().attach(`${what}, ${colorScheme}`, { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });
      }
    });
  }

  test('the morning follows the theme of the device', async ({ page, pageLine, stock }) => {
    pageLine.answerWith(FULL);
    const pages = pagesOf(stock, page);
    await page.emulateMedia({ colorScheme: 'light' });
    await pages.openMorning();
    await pages.expectText(OVERSPENT);
    expect(await measureBackgroundBrightness(page)).toBeGreaterThan(128);
    await page.emulateMedia({ colorScheme: 'dark' });
    expect(await measureBackgroundBrightness(page)).toBeLessThan(128);
  });
});
