import type { Page } from '@playwright/test';

import { DATABASE_DOWN, LOADING, SERVER_SILENT } from '../../support/app-page.js';
import type { PageLine } from '../../support/page-line.js';
import {
  CALCULATING_SHIFT,
  DISHES,
  EMPTY_SHIFT,
  FULL,
  FULL_SHIFT,
  FULL_SHIFT_ID,
  listOf,
  LONG_DISH,
  LONG_POINT,
  OPEN_SHIFT,
  OPEN_SHIFT_ID,
  UNKNOWN_COST_SHIFT,
} from '../../support/prepared-sales.js';
import { findSmallButtons, measureTextContrast, measureWidth, MIN_CONTRAST, PHONE_WIDTH } from '../../support/readability.js';
import { CALCULATING, DISH_OR_PREPARATION, PARTIAL, SalesPages, shownBelowZero, shownCost, shownFoodCost, shownOwnCost, shownSum, UNMATCHED } from '../../support/sales-pages.js';
import { expect, test } from '../../support/sales-system.js';
import { wholeNumber } from '../../support/shifts-page.js';
import { ADVICE, PAGE_UPDATE_TIMEOUT_MS } from '../../support/status-page.js';
import { shownAverage, shownQuantity } from '../../support/stock-pages.js';
import type { StockSystem } from '../../support/stock-system.js';

/** Every state of the pages of this ticket (S50) and how it looks (S51). The answers of the server are put together here. */
test.describe.configure({ mode: 'default', timeout: 60_000 });

const NO_TROUBLE = /не отвечает|недоступн|ошибк/i;
const COLOR_SCHEMES = ['light', 'dark'] as const;
const NOT_FOR_PEOPLE = /[a-z]+_[a-z]+|undefined|null|NaN|Invalid/;
/** A cost that is not known must not look like a cost of nothing. */
const ZERO_MONEY = /(?<![\d,])0(,0+)? ?₽/;
const ANY_FOOD_COST = /\d ?%/;
const UNKNOWN_ID = '01990000-0000-4000-8000-00000000dead';

function pagesOf(stock: StockSystem, page: Page): SalesPages {
  return new SalesPages(page, stock.system.webUrl);
}

const ADDRESSES = {
  shifts: { open: (pages: SalesPages) => pages.openShifts(), content: [wholeNumber(241), shownCost('11605.80')], later: [shownSum('4500')] },
  'shifts/<id>': { open: (pages: SalesPages) => pages.openShift(FULL_SHIFT_ID), content: [/перепелиными/, shownSum('44599.50')], later: [/Списано со склада/] },
  'recipes with dishes': { open: (pages: SalesPages) => pages.open('recipes'), content: [/перепелиными/, shownSum('1450.50')], later: [/Чай/] },
  'recipes/new for a dish': { open: (pages: SalesPages) => pages.open('recipes/new'), content: [DISH_OR_PREPARATION], later: [/сколько взять/i] },
} as const;

test.describe('states', () => {
  for (const [name, { open, content, later }] of Object.entries(ADDRESSES)) {
    const expectContent = async (pages: SalesPages): Promise<void> => {
      await pages.waitForBlock(content, PAGE_UPDATE_TIMEOUT_MS);
      for (const text of later) await pages.expectText(text);
    };

    test(`${name}: says that it is loading, and then shows what has come`, async ({ page, pageLine, stock }) => {
      pageLine.answerWith(FULL);
      const release = pageLine.hold();
      const pages = pagesOf(stock, page);
      await open(pages);
      await pages.expectText(LOADING);
      const loading = await pages.text();
      expect(loading).not.toMatch(NO_TROUBLE);
      expect(loading, 'nobody knows yet whether there is anything').not.toMatch(/пока нет|пусто|group:create|нет рецептуры|не найден|такой смены|\d ?₽/i);

      release();
      await expectContent(pages);
      await pages.expectNoText(/загружа/i);
      await pages.expectNoText(NO_TROUBLE);
    });

    for (const [trouble, text] of [
      ['server silent', SERVER_SILENT],
      ['proxy answers', SERVER_SILENT],
      ['database down', DATABASE_DOWN],
    ] as const) {
      test(`${name}: ${trouble}, the page says so, gives advice and recovers`, async ({ page, pageLine, stock }) => {
        pageLine.answerWith(FULL);
        pageLine.breakFor('questions', trouble);
        const pages = pagesOf(stock, page);
        await open(pages);
        await pages.expectText(text);
        expect(await pages.text()).toMatch(ADVICE);
        await pages.expectNoText(/пока нет|пусто|group:create|нет рецептуры|не найден|такой смены/i);

        pageLine.repair();
        const again = pages.main.getByRole('button', { name: /повтор|обнов|ещё раз/i });
        if (await again.isVisible()) await again.click();
        await expectContent(pages);
        await pages.expectNoText(text);
      });
    }
  }

  for (const name of ['shifts', 'shifts/<id>'] as const) {
    test(`${name}: a trouble that comes later is told above, and what was there stays`, async ({ page, pageLine, stock }) => {
      pageLine.answerWith(FULL);
      const pages = pagesOf(stock, page);
      const { open, content } = ADDRESSES[name];
      await open(pages);
      await pages.waitForBlock(content, PAGE_UPDATE_TIMEOUT_MS);

      pageLine.breakFor('questions', 'server silent');

      await pages.expectText(SERVER_SILENT, PAGE_UPDATE_TIMEOUT_MS);
      await pages.waitForBlock(content);
    });
  }

  test('a shift that nobody knows: the page says so and leads back', async ({ page, stock }) => {
    const pages = pagesOf(stock, page);
    for (const id of [UNKNOWN_ID, '242']) {
      await pages.openShift(id);
      await pages.expectText(/нет такой смены|такой смены нет|смена не найдена|не знает/i);
      expect(await pages.text()).toMatch(ADVICE);
      await pages.expectNoText(NO_TROUBLE);
      await pages.expectNoText(/выручка|₽/i);
      await expect(pages.main.locator('a[href$="/shifts"]').first()).toBeVisible();
    }
  });

  test('without dishes, a group M of an earlier version, «Рецептуры» names the command and still shows the preparations', async ({ page, pageLine, stock }) => {
    pageLine.answerWith({ ...FULL, '/api/dishes': { ...DISHES, dishes: [] } });
    const pages = pagesOf(stock, page);
    await pages.open('recipes');
    await pages.expectText(/Соус «Цезарь»/);
    await pages.expectText(/pnpm group:create M/);
    await pages.expectNoText(NO_TROUBLE);
  });
});

test.describe('what the numbers look like', () => {
  test('«Смены»: the cost with its kopecks, the food cost with one place, and an incomplete one says how much revenue has no cost', async ({ page, pageLine, stock }) => {
    pageLine.answerWith(FULL);
    const pages = pagesOf(stock, page);
    await pages.openShifts();

    const complete = await pages.waitForBlock([wholeNumber(242), shownSum('4500'), /себестоимость/i, shownCost('620.00'), /фудкост/i, shownFoodCost('12.0')]);
    expect(complete.text).not.toMatch(PARTIAL);
    expect(complete.text, 'only this shift').not.toMatch(wholeNumber(241));
    const partial = await pages.waitForBlock([wholeNumber(241), shownSum('84100'), shownCost('11605.80'), shownFoodCost('13.8'), PARTIAL, shownSum('39500.50')]);
    expect(partial.text, 'only this shift').not.toMatch(wholeNumber(242));
    await expect(pages.shiftLink(FULL_SHIFT_ID)).toBeVisible();
    await expect(pages.shiftLink(OPEN_SHIFT_ID)).toBeVisible();
    await pages.expectNoText(NOT_FOR_PEOPLE);
  });

  for (const [what, shift, text] of [
    ['a cost that is being calculated', CALCULATING_SHIFT, CALCULATING],
    ['a cost that nobody knows', UNKNOWN_COST_SHIFT, /себестоимость/i],
    ['a shift without a sale', EMPTY_SHIFT, wholeNumber(242)],
  ] as const) {
    test(`${what} is told in words and never as nothing`, async ({ page, pageLine, stock }) => {
      pageLine.answerWith({ ...FULL, '/api/shifts': listOf(shift), [`/api/shifts/${OPEN_SHIFT_ID}`]: shift });
      const pages = pagesOf(stock, page);
      for (const open of [() => pages.openShifts(), () => pages.openShift(OPEN_SHIFT_ID)]) {
        await open();
        await pages.expectText(wholeNumber(242));
        await pages.expectText(text);
        const shown = await pages.text();
        expect(shown).not.toMatch(ANY_FOOD_COST);
        if (shift !== EMPTY_SHIFT) expect(shown).not.toMatch(ZERO_MONEY);
        expect(shown).not.toMatch(shift === CALCULATING_SHIFT ? PARTIAL : CALCULATING);
        expect(shown).not.toMatch(NOT_FOR_PEOPLE);
        expect(shown).not.toMatch(NO_TROUBLE);
      }
    });
  }

  test('a shift appears calculated on the open page as soon as the server says so', async ({ page, pageLine, stock }) => {
    pageLine.answerWith({ ...FULL, [`/api/shifts/${OPEN_SHIFT_ID}`]: CALCULATING_SHIFT });
    const pages = pagesOf(stock, page);
    await pages.openShift(OPEN_SHIFT_ID);
    await pages.expectText(CALCULATING);
    pageLine.answerWith({ [`/api/shifts/${OPEN_SHIFT_ID}`]: OPEN_SHIFT });
    await pages.expectText(shownCost('620.00'), PAGE_UPDATE_TIMEOUT_MS);
    await pages.expectNoText(CALCULATING);
  });

  test('one shift: every dish with what is missing and what to do, the stock and the earlier versions', async ({ page, pageLine, stock }) => {
    pageLine.answerWith(FULL);
    const pages = pagesOf(stock, page);
    await pages.openShift(FULL_SHIFT_ID);
    await expect(pages.shiftHeading(241)).toBeVisible();

    await pages.waitForBlock([/выручка/i, shownSum('84100')]);
    await pages.waitForBlock([shownCost('11605.80'), shownFoodCost('13.8'), PARTIAL, shownSum('39500.50')]);
    await pages.expectText(/112 чеков/);
    await pages.expectText(new RegExp(LONG_POINT));
    const known = await pages.waitForBlock([/перепелиными/, wholeNumber(99), shownSum('44599.50'), shownOwnCost('11605.80'), shownFoodCost('26.0')]);
    expect(known.text).not.toMatch(UNMATCHED);
    const strangers = [/Борщ/, /карбонара/, /Чизкейк/, /рибай/];
    const problems = [
      [/Борщ/, wholeNumber(10), shownSum('20000'), UNMATCHED],
      [/карбонара/, wholeNumber(7), shownSum('10000.50'), /рецептур/i],
      [/Чизкейк/, wholeNumber(6), shownSum('6000'), /склад/i],
      [/рибай/, wholeQuantity('0,35'), shownSum('3500'), /приёмк|остат|посчит/i],
    ] as const;
    for (const [index, patterns] of problems.entries()) {
      const row = await pages.expectAlone(patterns, strangers.filter((_one, place) => place !== index));
      expect(row.text, 'what to do').toMatch(ADVICE);
      expect(row.text, 'nobody knows its cost').not.toMatch(/%/);
      if (index > 0) expect(row.text).not.toMatch(UNMATCHED);
    }
    const [borscht, pasta] = [await pages.waitForBlock(problems[0]), await pages.waitForBlock(problems[1])];
    expect(borscht.bottom, 'the largest sum stands first').toBeLessThanOrEqual(pasta.top + 1);

    await pages.waitForBlock([/Списано со склада/, /Куриное филе/, /Шафран/]);
    await pages.waitForBlock([/Куриное филе/, shownQuantity('1234.568'), shownOwnCost('11595.80')]);
    await pages.waitForBlock([/Шафран/, /меньше 0,001 кг/i, shownOwnCost('10.00')]);

    const earlier = await pages.waitForBlock([/касса исправила смену/i, shownSum('84500'), shownSum('83900')]);
    expect(earlier.text, 'when it was corrected, twice').toMatch(/\d{1,2}:\d{2}.*\d{1,2}:\d{2}/);
    await pages.expectNoText(NOT_FOR_PEOPLE);
    await pages.expectNoText(/\d,\d{4}/);
  });

  test('a shift that was never corrected does not speak about corrections', async ({ page, pageLine, stock }) => {
    pageLine.answerWith(FULL);
    const pages = pagesOf(stock, page);
    await pages.openShift(OPEN_SHIFT_ID);
    await pages.expectText(shownCost('620.00'));
    await pages.expectText(/открыт/i);
    await pages.expectNoText(/исправил/i);
  });

  test('a shift that is not at a known point of sale says so', async ({ page, pageLine, stock }) => {
    pageLine.answerWith({ ...FULL, [`/api/shifts/${FULL_SHIFT_ID}`]: { ...FULL_SHIFT, pointOfSale: null } });
    const pages = pagesOf(stock, page);
    await pages.openShift(FULL_SHIFT_ID);
    await pages.waitForBlock([/Чизкейк/, /склад/i]);
    await pages.expectNoText(new RegExp(LONG_POINT));
    await pages.expectNoText(NOT_FOR_PEOPLE);
  });

  test('«Склад» below zero: marked, with a reason once and an advice, also if it is less than a gram', async ({ page, pageLine, stock }) => {
    pageLine.answerWith(FULL);
    const pages = pagesOf(stock, page);
    await pages.open('stock');
    const strangers = [/Масло оливковое/, /Яйцо/];
    const chicken = await pages.expectAlone([/Куриное филе/, shownBelowZero('12 345.679'), shownAverage('353.10'), /[-−–] ?4 359 259,22 ₽/], strangers);
    const sauce = await pages.expectAlone([/Соус «Цезарь»/, /0,001 кг/], strangers);
    expect(sauce.text, 'a little below nothing is not nothing').not.toMatch(/(?<![\d,])0 кг/);
    const oil = await pages.waitForBlock([/Масло оливковое/, shownQuantity('2.5', 'l')]);
    expect(oil.text).not.toMatch(/[-−–] ?2,5/);
    const text = await pages.text();
    expect(text).toMatch(/прода[а-яё]+ больше/i);
    expect(text).toMatch(/при[её]мк/i);
    expect(text).toMatch(ADVICE);
    // More than the sign: a word or a colour that the others do not have.
    const colours = await Promise.all([/Куриное филе/, /Масло оливковое/].map((name) => quantityLook(page, name)));
    expect(colours[0], `${chicken.text} looks different from ${oil.text}`).not.toBe(colours[1]);
  });

  test('the journal: a shift that the till has corrected, and recipes of a dish and of a preparation', async ({ page, pageLine, stock }) => {
    pageLine.answerWith(FULL);
    const pages = pagesOf(stock, page);
    await pages.open('journal');

    const shift = await pages.waitForBlock([/касса/i, /исправ/i, wholeNumber(241), shownSum('84100'), shownSum('84500'), wholeNumber(112), wholeNumber(113)]);
    expect(shift.text, 'neither a person nor a warehouse nor a price').not.toMatch(/Анна|Склад пиццы|₽\/|Исправить цену/);
    const ofDish = await pages.waitForBlock([/рецептур/i, /перепелиными/, /порци/i, wholeNumber(4), shownQuantity('0.6')]);
    expect(ofDish.text).toMatch(/20 нояб|20\.11/);
    const ofPreparation = await pages.waitForBlock([/рецептур/i, /Чесночное масло/, shownQuantity('3', 'l')]);
    expect(ofPreparation.text).not.toMatch(/порци/i);
    await pages.expectNoText(NOT_FOR_PEOPLE);
  });

  test('«Рецептуры»: the price, the recipe in force, and the others behind a button', async ({ page, pageLine, stock }) => {
    pageLine.answerWith(FULL);
    const pages = pagesOf(stock, page);
    await pages.open('recipes');

    const long = await pages.expectAlone([/перепелиными/, shownSum('1450.50'), shownQuantity('0.15'), shownQuantity('0.03'), /20 нояб|20\.11/], [/карбонара/, /Чай/]);
    expect(long.text).not.toMatch(/нет рецептуры|0,77|0,66/i);
    await pages.expectAlone([/карбонара/, shownSum('520'), /нет рецептуры/i], [/Чай/]);
    const tea = await pages.expectAlone([/Чай/, /нет рецептуры/i], [/карбонара/]);
    expect(tea.text, 'no price is no zero').not.toMatch(ZERO_MONEY);
    await pages.reveal(shownQuantity('0.77'));
    await pages.reveal(shownQuantity('0.66'));
    await pages.expectNoText(NOT_FOR_PEOPLE);
  });

  test('a new recipe of a dish: begins with the one in force, or with one portion, and is sent as that of a dish', async ({ page, pageLine, stock }) => {
    pageLine.answerWith(FULL);
    const pages = pagesOf(stock, page);
    await pages.open('recipes/new');
    await pages.choose(DISH_OR_PREPARATION, LONG_DISH);
    await expect(pages.portions).toHaveValue('1');
    await expect(pages.taken(0)).toHaveValue('0,15');
    await pages.choose(DISH_OR_PREPARATION, 'Соус «Цезарь»');
    await expect(pages.output).toHaveValue('2');
    await expect(pages.portions).toHaveCount(0);
    await expect(pages.taken(0)).toHaveValue('1,2');
    await pages.choose(DISH_OR_PREPARATION, 'Паста карбонара');
    await expect(pages.portions).toHaveValue('1');
    await expect(pages.taken(0)).toHaveValue('');
  });
});

/** Colour, weight and background of the text with the quantity in the line of an item. */
function quantityLook(page: Page, name: RegExp): Promise<string> {
  return page.evaluate((pattern) => {
    const lines = [...document.querySelectorAll<HTMLElement>('main li, main tr')].filter((line) => new RegExp(pattern).test(line.innerText));
    const line = lines.toSorted((one, other) => one.innerText.length - other.innerText.length)[0];
    const quantity = [...(line?.querySelectorAll<HTMLElement>('*') ?? [])].findLast((element) => /^\s*[-−–]?\s?[\d\s]+(,\d+)?\s(кг|л)/.test(element.innerText));
    if (!quantity) throw new Error(`There is no quantity in the line of ${pattern}`);
    const { color, fontWeight, backgroundColor } = getComputedStyle(quantity);
    return [color, fontWeight, backgroundColor].join(' ');
  }, name.source);
}

function wholeQuantity(text: string): RegExp {
  return new RegExp(`(?<![\\d,.])${text}(?![\\d,.])`);
}

test.describe('S51: phone, contrast and themes', () => {
  test.use({
    viewport: { width: PHONE_WIDTH, height: 740 },
    isMobile: true,
    hasTouch: true,
    contextOptions: { reducedMotion: 'reduce' },
  });

  interface View {
    readonly open: (pages: SalesPages) => Promise<void>;
    readonly answers?: Readonly<Record<string, unknown>>;
    readonly prepare?: (line: PageLine) => unknown;
    /** What a person does before looking. */
    readonly act?: (pages: SalesPages) => Promise<void>;
    readonly landmark: RegExp;
  }

  const LARGE = { ...FULL_SHIFT, total: '99999999.99', costing: { ...FULL_SHIFT.costing, cost: '88888888.88', revenueWithoutCost: '77777777.77' } };
  const views: Record<string, View> = {
    'the shifts with costs': { open: (pages) => pages.openShifts(), landmark: PARTIAL },
    'the shifts with large sums': { open: (pages) => pages.openShifts(), answers: { '/api/shifts': listOf({ ...LARGE, closedAt: null }, { ...LARGE, id: OPEN_SHIFT_ID }) }, landmark: /88 888 888,88 ₽/ },
    'a shift that is being calculated': { open: (pages) => pages.openShifts(), answers: { '/api/shifts': listOf(CALCULATING_SHIFT, { ...CALCULATING_SHIFT, id: FULL_SHIFT_ID, closedAt: '2026-12-22T20:15:00.000Z' }) }, landmark: CALCULATING },
    'one shift with everything': { open: (pages) => pages.openShift(FULL_SHIFT_ID), landmark: /касса исправила смену/i },
    'one shift with large sums': { open: (pages) => pages.openShift(FULL_SHIFT_ID), answers: { [`/api/shifts/${FULL_SHIFT_ID}`]: LARGE }, landmark: /88 888 888,88 ₽/ },
    'one shift that is being calculated': { open: (pages) => pages.openShift(OPEN_SHIFT_ID), answers: { [`/api/shifts/${OPEN_SHIFT_ID}`]: CALCULATING_SHIFT }, landmark: CALCULATING },
    'one shift without a sale': { open: (pages) => pages.openShift(OPEN_SHIFT_ID), answers: { [`/api/shifts/${OPEN_SHIFT_ID}`]: EMPTY_SHIFT }, landmark: wholeNumber(242) },
    'one shift on its way': { open: (pages) => pages.openShift(FULL_SHIFT_ID), prepare: (line) => line.hold(), landmark: LOADING },
    'one shift without a server': { open: (pages) => pages.openShift(FULL_SHIFT_ID), prepare: (line) => line.breakFor('questions', 'server silent'), landmark: SERVER_SILENT },
    'one shift without a database': { open: (pages) => pages.openShift(FULL_SHIFT_ID), prepare: (line) => line.breakFor('questions', 'database down'), landmark: DATABASE_DOWN },
    'the recipes with dishes': {
      open: (pages) => pages.open('recipes'),
      act: async (pages) => {
        await pages.reveal(shownQuantity('0.77'));
      },
      landmark: /Паста карбонара/,
    },
    'the recipes without dishes': { open: (pages) => pages.open('recipes'), answers: { '/api/dishes': { ...DISHES, dishes: [] } }, landmark: /group:create/ },
    'a new recipe of a dish': { open: (pages) => pages.open('recipes/new'), act: (pages) => pages.choose(DISH_OR_PREPARATION, LONG_DISH), landmark: /порци/i },
    'the stock below zero': { open: (pages) => pages.open('stock'), landmark: /прода[а-яё]+ больше/i },
    'the journal with a corrected shift': { open: (pages) => pages.open('journal'), landmark: /порци/i },
  };

  test('an unknown shift is readable too', async ({ page, stock }) => {
    const pages = pagesOf(stock, page);
    await pages.openShift(UNKNOWN_ID);
    await pages.expectText(/нет такой смены|такой смены нет|смена не найдена|не знает/i);
    await expectReadable(page, 'an unknown shift');
  });

  for (const [name, { open, answers = {}, prepare, act, landmark }] of Object.entries(views)) {
    test(`readable at ${PHONE_WIDTH} px in both themes: ${name}`, async ({ page, pageLine, stock }) => {
      pageLine.answerWith({ ...FULL, ...answers });
      prepare?.(pageLine);
      const pages = pagesOf(stock, page);
      await open(pages);
      await act?.(pages);
      await pages.expectText(landmark);
      await expectReadable(page, name);
    });
  }
});

async function expectReadable(page: Page, name: string): Promise<void> {
  const width = await measureWidth(page);
  expect.soft(width.viewportWidth, 'the page must use the width of the phone').toBe(PHONE_WIDTH);
  expect.soft(width.contentWidth, 'no horizontal scroll').toBeLessThanOrEqual(PHONE_WIDTH);
  expect.soft(width.cutTexts, 'no text outside of the screen').toEqual([]);
  expect.soft(await findSmallButtons(page), 'buttons smaller than 44x44').toEqual([]);
  // The way to a shift is a link, and a thumb has to hit it like a button.
  const links = await page.locator('main a[href*="/shifts/"]').all();
  for (const link of links) expect.soft((await link.boundingBox())?.height ?? 0, 'the link to a shift').toBeGreaterThanOrEqual(44);
  for (const colorScheme of COLOR_SCHEMES) {
    await page.emulateMedia({ colorScheme });
    const contrasts = await measureTextContrast(page);
    expect.soft(contrasts.length, 'the page has text to measure').toBeGreaterThan(0);
    expect.soft(contrasts.filter(({ ratio }) => ratio < MIN_CONTRAST), `text with low contrast in the ${colorScheme} theme`).toEqual([]);
    await test.info().attach(`${name}, ${colorScheme}`, { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });
  }
}
