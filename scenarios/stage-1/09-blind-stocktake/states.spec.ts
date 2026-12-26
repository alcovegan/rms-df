import type { Page } from '@playwright/test';

import { DATABASE_DOWN, LOADING, SERVER_SILENT } from '../../support/app-page.js';
import {
  AGREES,
  BELOW_ZERO,
  CHANGED_SINCE,
  CLEAR,
  COUNT_ADDRESS,
  CountPages,
  GUESSED,
  COOKING,
  MISTYPED,
  NOT_COUNTED,
  NOT_FOR_PEOPLE,
  NOT_REAL,
  RECEIPT,
  RECORD_FIRST_OF_ALL,
  REST_WAITS,
  SHORTAGE,
  shownFound,
  shownProgress,
  shownShortage,
  shownSurplus,
  SOLD_MORE,
  START_COUNT,
  SURPLUS,
} from '../../support/count-pages.js';
import { named } from '../../support/kitchen-pages.js';
import type { PageLine } from '../../support/page-line.js';
import {
  AGREED_COUNT_ID,
  CHANGED_COUNT_ID,
  EMPTY_SHEET,
  FULL,
  FULL_COUNT_ID,
  LACKING_SAUCE,
  LACKING_SAUCE_ID,
  LARGE_SHEET,
  LONG_ITEM,
  LONG_USER,
  RECORDED,
  RECORDED_SAUCE,
  SHEET_ITEMS,
  WAREHOUSE_ID,
  WAREHOUSE_NAME,
  WITHOUT_GROUP,
} from '../../support/prepared-counts.js';
import { findSmallButtons, measureTextContrast, measureWidth, MIN_BUTTON_SIZE, MIN_CONTRAST, PHONE_WIDTH } from '../../support/readability.js';
import { ADVICE, PAGE_UPDATE_TIMEOUT_MS } from '../../support/status-page.js';
import { counted, countOf, sheetAddress } from '../../support/stock-counts-api.js';
import { expect, test } from '../../support/stock-counts-system.js';
import { shownQuantity, WAREHOUSE, WHO } from '../../support/stock-pages.js';
import type { StockSystem } from '../../support/stock-system.js';

/** Every state of the two new pages (S50) and how it looks (S51). The answers of the server are put together here. */
test.describe.configure({ mode: 'default', timeout: 60_000 });

const NO_TROUBLE = /не отвечает|недоступн|ошибк/i;
const NOTHING_YET = /пока нет|пусто|group:create|нет такой|не найден|не знает/i;
const UNKNOWN_ID = '01990000-0000-4000-8000-00000000dead';
const COLOR_SCHEMES = ['light', 'dark'] as const;
const MEAT = { name: LONG_ITEM };
const USER = 'Анна Волкова';

function pagesOf(stock: StockSystem, page: Page): CountPages {
  return new CountPages(page, stock.system.webUrl);
}

/** The only warehouse of the prepared answers, whether the page has suggested it or not. */
async function chooseWarehouse(pages: CountPages): Promise<void> {
  await pages.choose(WAREHOUSE, WAREHOUSE_NAME);
  await expect(pages.fields.first()).toBeVisible({ timeout: PAGE_UPDATE_TIMEOUT_MS });
}

const PAGES = {
  'stock/count': {
    open: (pages: CountPages) => pages.openCount(),
    expectContent: async (pages: CountPages) => {
      await expect(pages.choice(WAREHOUSE)).toBeVisible({ timeout: PAGE_UPDATE_TIMEOUT_MS });
      await chooseWarehouse(pages);
      await expect(pages.fields).toHaveCount(SHEET_ITEMS.length);
    },
  },
  'stock/count/<id>': {
    open: (pages: CountPages) => pages.openResult(FULL_COUNT_ID),
    expectContent: async (pages: CountPages) => {
      await pages.waitForBlock([named(MEAT), shownShortage('0.8', '282.48')], PAGE_UPDATE_TIMEOUT_MS);
    },
  },
} as const;

test.describe('states', () => {
  for (const [name, { open, expectContent }] of Object.entries(PAGES)) {
    test(`/${name}: says that it is loading, and then shows what has come`, async ({ page, pageLine, stock }) => {
      pageLine.answerWith(FULL);
      const release = pageLine.hold();
      const pages = pagesOf(stock, page);
      await open(pages);
      await pages.expectText(LOADING);
      const loading = await pages.text();
      expect(loading).not.toMatch(NO_TROUBLE);
      expect(loading, 'nobody knows yet whether there is anything').not.toMatch(NOTHING_YET);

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
      test(`/${name}: ${trouble}, the page says so, gives advice and recovers`, async ({ page, pageLine, stock }) => {
        pageLine.answerWith(FULL);
        pageLine.breakFor('questions', trouble);
        const pages = pagesOf(stock, page);
        await open(pages);
        await pages.expectText(text);
        expect(await pages.text()).toMatch(ADVICE);
        await pages.expectNoText(NOTHING_YET);

        pageLine.repair();
        // Either the page asks again by itself or it has a button for it.
        const again = pages.main.getByRole('button', { name: /^(повторить|обновить|ещё раз)/i });
        if (await again.isVisible()) await again.click();
        await expectContent(pages);
        await pages.expectNoText(text);
      });
    }
  }

  test('/stock/count: without a group the page names the command that brings it', async ({ page, pageLine, stock }) => {
    pageLine.answerWith(WITHOUT_GROUP);
    const pages = pagesOf(stock, page);
    await pages.openCount();
    await pages.expectText(/pnpm group:create M/);
    await pages.expectNoText(NO_TROUBLE);
    await expect(pages.fields).toHaveCount(0);
    await expect(pages.mainButton).toHaveCount(0);
  });

  test('/stock/count: while the sheet is on its way nobody says that there is nothing to be counted', async ({ page, pageLine, stock }) => {
    pageLine.answerWith(FULL);
    const release = pageLine.holdQuestions(sheetAddress({ id: WAREHOUSE_ID }));
    const pages = pagesOf(stock, page);
    await pages.openCount();
    await pages.choose(WAREHOUSE, WAREHOUSE_NAME);
    await pages.expectText(LOADING);
    await pages.expectNoText(/посчитано|нечего считать|начальн[а-яё]+ остат/i);
    await expect(pages.fields).toHaveCount(0);

    release();
    await expect(pages.fields).toHaveCount(SHEET_ITEMS.length);
  });

  test('/stock/count: a trouble that comes later takes nothing away from somebody who counts', async ({ page, pageLine, stock }) => {
    pageLine.answerWith(FULL);
    const pages = pagesOf(stock, page);
    await pages.openCount();
    await chooseWarehouse(pages);
    await pages.field(MEAT).fill('3,2');

    pageLine.breakFor('questions', 'server silent');
    const asked = pageLine.asked.length;
    await pages.lookAgain();
    await expect.poll(() => pageLine.asked.length, 'the page has asked in vain').toBeGreaterThan(asked);

    await expect(pages.fields).toHaveCount(SHEET_ITEMS.length);
    await expect(pages.field(MEAT)).toHaveValue('3,2');
    await expect(pages.field(MEAT)).toBeEditable();
  });

  test('/stock/count/<id>: a trouble that comes later is told above, and what was there stays', async ({ page, pageLine, stock }) => {
    pageLine.answerWith(FULL);
    const pages = pagesOf(stock, page);
    await pages.openResult(FULL_COUNT_ID);
    await pages.waitForBlock([named(MEAT), shownShortage('0.8', '282.48')]);

    pageLine.breakFor('questions', 'server silent');
    await pages.lookAgain();

    await pages.expectText(SERVER_SILENT, PAGE_UPDATE_TIMEOUT_MS);
    await pages.waitForBlock([named(MEAT), shownShortage('0.8', '282.48')]);
  });

  test('/stock/count/<id>: a count that nobody knows: the page says so and leads on', async ({ page, shop, stock }) => {
    const receipt = await shop.receive([[await shop.goods(), '1', '1']], 60);
    const pages = pagesOf(stock, page);
    for (const id of [UNKNOWN_ID, receipt, '242']) {
      await pages.openResult(id);
      await pages.expectText(/нет такой|такой[^.]{0,20} нет|не найден|не знает/i);
      expect(await pages.text()).toMatch(ADVICE);
      await pages.expectNoText(NO_TROUBLE);
      await pages.expectNoText(/₽|загружа/i);
      await expect(pages.main.locator('a[href$="/journal"], a[href$="/stock"], a[href$="/stock/count"]').first()).toBeVisible();
    }
  });

  test('/stock/correction/<id>: there is nothing to correct in a count', async ({ counts, page, shop, stock }) => {
    const oil = await shop.goods('l');
    await shop.receive([[oil, '5', '100']], 100);
    const body = countOf(shop.warehouse, [counted(oil, '3')]);
    expect((await counts.send(body, await stock.user())).status).toBe(201);
    const pages = pagesOf(stock, page);

    await pages.openCorrection(body.id);

    await pages.expectText(/нет|нельзя|не найден/i);
    await expect(pages.price()).toHaveCount(0);
    await pages.expectNoText(/сервер не отвечает|загружа|[a-z]+_[a-z]+|undefined/i);
  });
});

test.describe('what the pages say', () => {
  // In one column: on a wide screen an item may stand beside another one.
  test.use({ viewport: { width: PHONE_WIDTH, height: 740 } });

  test('the form explains the empty field, the hidden figure, what to record first and the best time to count', async ({ page, pageLine, stock }) => {
    pageLine.answerWith(FULL);
    const pages = pagesOf(stock, page);
    await pages.openCount();
    await chooseWarehouse(pages);

    await pages.expectText(NOT_COUNTED);
    await pages.expectText(/не (показыва|подсказыва|скаж|видн)|вслепую|скрыт/i);
    await pages.expectText(/прода[^.]{0,120}кухн|кухн[^.]{0,120}прода|прода[^.]*\.[^.]{0,120}кухн/i);
    await pages.expectText(shownProgress(0, SHEET_ITEMS.length));
    const first = await pages.waitForBlock([RECORD_FIRST_OF_ALL]);
    expect(first.top, 'receipts and cookings come first, so it stands above the list').toBeLessThan((await pages.fields.first().boundingBox())?.y ?? 0);
    await pages.expectNoText(NOT_FOR_PEOPLE);
    await pages.expectNoText(/₽/);
  });

  test('the result: shortages first, then surpluses, then the rest, and the two sums apart above them', async ({ page, pageLine, stock }) => {
    pageLine.answerWith(FULL);
    const pages = pagesOf(stock, page);
    await pages.openResult(FULL_COUNT_ID);

    const meat = await pages.waitForBlock([named(MEAT), shownQuantity('3.2'), shownQuantity('4'), shownShortage('0.8', '282.48')]);
    const sauce = await pages.waitForBlock([/Соус «Цезарь»/, shownQuantity('0'), shownQuantity('999999.999'), shownShortage('999999.999', '299999999.70')]);
    const saffron = await pages.waitForBlock([/Шафран/, SHORTAGE]);
    const eggs = await pages.waitForBlock([/Яйцо/, shownQuantity('1234', 'piece'), shownQuantity('1200', 'piece'), shownSurplus('34', '408.00', 'piece')]);
    const oil = await pages.waitForBlock([/Масло оливковое/, shownQuantity('1.5', 'l'), shownSurplus('3.5', '875.50', 'l')]);
    const flour = await pages.waitForBlock([/Мука/, shownQuantity('25'), AGREES]);
    for (const { text } of [meat, sauce, saffron]) expect(text, 'only what is missing').not.toMatch(SURPLUS);
    for (const { text } of [eggs, oil]) expect(text, 'only what is too much').not.toMatch(SHORTAGE);
    expect(flour.text).not.toMatch(/недостач|излиш/i);

    const [missing, more] = [Math.max(meat.top, sauce.top, saffron.top), [eggs.top, oil.top]];
    expect(missing, 'shortages stand above surpluses').toBeLessThan(Math.min(...more));
    expect(Math.max(...more), 'and what agrees stands last').toBeLessThan(flour.top);
    const first = Math.min(meat.top, sauce.top, saffron.top);
    for (const [word, sum] of [[SHORTAGE, '300000282.19'], [SURPLUS, '1283.50']] as const) {
      const total = await pages.waitForBlock([word, shownFound(sum)]);
      expect(total.top, `the sum ${sum} stands above the items`).toBeLessThan(first);
    }
    await pages.expectNoText(shownFound('299998998.69')); // nobody sets one off against the other

    await pages.expectText(new RegExp(LONG_USER));
    await pages.expectText(named({ name: WAREHOUSE_NAME }));
    await pages.expectText(/25 декабря/i);
    for (const { text } of [meat, eggs, flour]) expect(text, 'nothing has changed since').not.toMatch(CHANGED_SINCE);
    await pages.expectNoText(GUESSED);
    await pages.expectNoText(NOT_FOR_PEOPLE);
    await pages.expectNoText(/\d\.\d|\bkg\b|piece/);
  });

  test('a difference that would look like nothing is told as less than something', async ({ page, pageLine, stock }) => {
    pageLine.answerWith(FULL);
    const pages = pagesOf(stock, page);
    await pages.openResult(FULL_COUNT_ID);

    const saffron = await pages.waitForBlock([/Шафран/, SHORTAGE]);
    expect(saffron.text).toMatch(/недостача[^\d]{0,15}меньше 0,001 кг/i);
    expect(saffron.text).toMatch(/меньше копейки/i);
    expect(saffron.text, 'and never as nothing').not.toMatch(/(?<![\d,])0 (кг|₽)|(?<!\d)0,00 ₽|сходится/i);
  });

  test('books below zero: the page says what it means and what to do, only there', async ({ page, pageLine, stock }) => {
    pageLine.answerWith(FULL);
    const pages = pagesOf(stock, page);
    await pages.openResult(FULL_COUNT_ID);
    await pages.waitForBlock([/Масло оливковое/, /[-−–] ?2 л(?![а-яё])/]);
    // Whoever records the receipt only now would add it to goods that are counted already.
    const lacking = await pages.waitForBlock([BELOW_ZERO, RECEIPT, MISTYPED]);
    expect(lacking.text, 'a sentence of its own, and not the one about a typing mistake').not.toMatch(/журнал/i);
    await pages.expectNoText(SOLD_MORE);

    await pages.openResult(AGREED_COUNT_ID);
    await pages.waitForBlock([/Мука/, AGREES]);
    await pages.expectNoText(BELOW_ZERO);
    await pages.expectNoText(/недостача \d|излишек \d/i);
  });

  for (const [when, show] of [
    ['by its address', (pages: CountPages) => pages.openResult(LACKING_SAUCE_ID)],
    [
      'right after the recording',
      async (pages: CountPages) => {
        await pages.openCount();
        await pages.choose(WHO, USER);
        await chooseWarehouse(pages);
        await pages.field({ name: 'Соус «Цезарь»' }).fill('1');
        await pages.field({ name: 'Мука' }).fill('25');
        await pages.mainButton.click();
      },
    ],
  ] as const) {
    test(`a preparation below zero, ${when}: a cooking is missing, and nobody is sent to receive a sauce`, async ({ page, pageLine, stock }) => {
      pageLine.answerWith({ ...FULL, 'POST /api/stock-counts': RECORDED_SAUCE, '/api/stock-counts/*': LACKING_SAUCE });
      const pages = pagesOf(stock, page);
      await show(pages);

      await pages.waitForBlock([/Соус «Цезарь»/, /[-−–] ?0,5 кг(?![а-яё])/]);
      const lacking = await pages.waitForBlock([BELOW_ZERO, COOKING, MISTYPED]);
      expect(lacking.text, 'a sentence of its own, and not the one about a typing mistake').not.toMatch(/журнал/i);
      await pages.expectNoText(RECEIPT);
      await pages.expectNoText(SOLD_MORE);
    });
  }

  test('figures that are not those of the recording: what has happened, and what it was at first', async ({ page, pageLine, stock }) => {
    pageLine.answerWith(FULL);
    const pages = pagesOf(stock, page);
    await pages.openResult(CHANGED_COUNT_ID);

    await pages.waitForBlock([/Масло оливковое/, shownShortage('1.5', '375.00', 'l')]);
    await pages.expectText(CHANGED_SINCE);
    const oil = await pages.waitForBlock([/Масло оливковое/, shownShortage('1.5', '375.00', 'l'), shownQuantity('3.5', 'l'), shownFound('875.50')]);
    expect(oil.text, 'at first it was too much').toMatch(SURPLUS);
    await pages.waitForBlock([/Яйцо/, AGREES, shownQuantity('10', 'piece'), shownFound('120.00')]);
    const salt = await pages.waitForBlock([/Соль/, shownShortage('0.5', '10.00')]);
    expect(salt.text, 'here nothing has changed').not.toMatch(CHANGED_SINCE);
  });

  test('every result tells in the same words what to do about a typing mistake, whatever its figures are', async ({ page, pageLine, stock }) => {
    pageLine.answerWith({ ...FULL, 'POST /api/stock-counts': RECORDED });
    const pages = pagesOf(stock, page);
    const advice = async (): Promise<string> => (await pages.waitForBlock([MISTYPED, /журнал/i, NOT_REAL])).text;

    const told: string[] = [];
    for (const id of [FULL_COUNT_ID, CHANGED_COUNT_ID, AGREED_COUNT_ID]) {
      await pages.openResult(id);
      told.push(await advice());
      await expect(pages.countAgain).toBeVisible();
    }
    await pages.openCount();
    await pages.choose(WHO, USER);
    await chooseWarehouse(pages);
    await pages.expectNoText(MISTYPED);
    await pages.field(MEAT).fill('3,2');
    await pages.mainButton.click();
    told.push(await advice());

    expect(told[0]).toMatch(/ошиб|опечат|не (так|то|ту)|неверн|неправильн/i);
    expect(told[0], 'the next difference is not a real one').toMatch(/недостач|излиш|разниц/i);
    expect(told[0], 'no figure of this count').not.toMatch(/\d/);
    expect(new Set(told).size, told.join(' | ')).toBe(1);

    await pages.openResult(AGREED_COUNT_ID);
    await pages.countAgain.click();
    await pages.expectForm();
    await chooseWarehouse(pages);
  });

  test('right after the recording the page says the same as by its address', async ({ page, pageLine, stock }) => {
    pageLine.answerWith({ ...FULL, 'POST /api/stock-counts': RECORDED });
    const pages = pagesOf(stock, page);
    await pages.openCount();
    await pages.choose(WHO, USER);
    await chooseWarehouse(pages);
    await pages.field(MEAT).fill('3,2');
    await pages.mainButton.click();

    const meat = await pages.waitForBlock([named(MEAT), shownQuantity('3.2'), shownQuantity('4'), shownShortage('0.8', '282.48')]);
    const eggs = await pages.waitForBlock([/Яйцо/, shownSurplus('34', '408.00', 'piece')]);
    const flour = await pages.waitForBlock([/Мука/, AGREES]);
    expect([meat.top < eggs.top, eggs.top < flour.top]).toEqual([true, true]);
    await pages.waitForBlock([SHORTAGE, shownFound('300000282.19')]);
    await pages.waitForBlock([SURPLUS, shownFound('1283.50')]);
    await pages.expectText(BELOW_ZERO);
    await expect(pages.fields, 'the form is gone').toHaveCount(0);
  });

  test('the journal tells a count in words and leads to its result', async ({ page, pageLine, stock }) => {
    pageLine.answerWith(FULL);
    const pages = pagesOf(stock, page);
    await pages.open('journal');

    const entry = await pages.waitForBlock([/инвентаризац/i, named({ name: WAREHOUSE_NAME }), new RegExp(USER), named(MEAT), /Мука/]);
    expect(entry.text).not.toMatch(/исправить цену|начальный остаток/i);
    await pages.waitForBlock([named(MEAT), shownQuantity('3.2'), SHORTAGE, shownQuantity('0.8')]);
    const eggs = await pages.waitForBlock([/Яйцо/, shownQuantity('1234', 'piece'), SURPLUS, shownQuantity('34', 'piece')]);
    expect(eggs.text, 'only this item').not.toMatch(/Мука|Масло/);
    await pages.expectNoText(NOT_FOR_PEOPLE);
    const way = pages.main.locator(`a[href$="/${COUNT_ADDRESS}/${FULL_COUNT_ID}"]`, { hasText: /открыть итог/i });
    expect((await way.boundingBox())?.height).toBeGreaterThanOrEqual(MIN_BUTTON_SIZE);
    await expect(pages.correctionLink(FULL_COUNT_ID)).toHaveCount(0);
  });
});

test.describe('S51: phone, contrast and themes', () => {
  test.use({
    viewport: { width: PHONE_WIDTH, height: 740 },
    isMobile: true,
    hasTouch: true,
    contextOptions: { reducedMotion: 'reduce' },
  });

  interface View {
    readonly open: (pages: CountPages) => Promise<void>;
    readonly answers?: Readonly<Record<string, unknown>>;
    readonly prepare?: (line: PageLine) => unknown;
    /** What a person does before looking. */
    readonly act?: (pages: CountPages, line: PageLine) => Promise<void>;
    readonly landmark: RegExp;
  }

  const form = (pages: CountPages) => pages.openCount();
  const result = (id: string) => (pages: CountPages) => pages.openResult(id);
  const fill = async (pages: CountPages) => {
    await pages.choose(WHO, USER);
    await chooseWarehouse(pages);
    await pages.field(MEAT).fill('999999,999');
    await pages.field({ name: 'Мука' }).fill('0');
  };
  const press = async (pages: CountPages) => {
    if (await pages.mainButton.isEnabled()) await pages.mainButton.tap();
  };
  const refused = (error: string) => async (pages: CountPages, line: PageLine) => {
    await fill(pages);
    line.refuseWith(409, { error });
    await press(pages);
    await expect(pages.action(CLEAR).first()).toBeVisible();
  };

  const views: Record<string, View> = {
    'the form with everything to be counted': { open: form, act: chooseWarehouse, landmark: shownProgress(0, SHEET_ITEMS.length) },
    'the form with quantities': { open: form, act: fill, landmark: shownProgress(2, SHEET_ITEMS.length) },
    'the form on its way': { open: form, prepare: (line) => line.hold(), landmark: LOADING },
    'the form without a server': { open: form, prepare: (line) => line.breakFor('questions', 'server silent'), landmark: SERVER_SILENT },
    'the form without a database': { open: form, prepare: (line) => line.breakFor('questions', 'database down'), landmark: DATABASE_DOWN },
    'the form without a group': { open: form, answers: WITHOUT_GROUP, landmark: /group:create/ },
    'an empty sheet': { open: form, answers: EMPTY_SHEET, act: (pages) => pages.choose(WAREHOUSE, WAREHOUSE_NAME), landmark: /начальн[а-яё]+ остат/i },
    'the form full of mistakes': {
      open: form,
      async act(pages) {
        await chooseWarehouse(pages);
        await pages.field(MEAT).fill('3,2005');
        await pages.field({ name: 'Соль' }).fill('много');
        await press(pages);
      },
      landmark: /знак|запят/i,
    },
    'a count without an answer': {
      open: form,
      async act(pages, line) {
        await fill(pages);
        line.breakFor('documents', 'server silent');
        await press(pages);
      },
      landmark: /не отвечает|нет ответа|нет связи/i,
    },
    'a count of something without an opening balance': { open: form, act: refused('no_opening_balance'), landmark: /начальн[а-яё]+ остат/i },
    'more than 200 quantities': {
      open: form,
      answers: { [sheetAddress({ id: WAREHOUSE_ID })]: { items: LARGE_SHEET } },
      async act(pages) {
        await pages.choose(WHO, USER);
        await chooseWarehouse(pages);
        for (const field of await pages.fields.all()) await field.fill('1');
        await pages.mainButton.tap();
        await expect(pages.firstPartButton).toBeInViewport({ ratio: 1 });
        await expect(pages.mainButton).toBeInViewport({ ratio: 1 });
      },
      landmark: /(?<!\d)200(?!\d)/,
    },
    'a result while the rest still waits': {
      open: form,
      answers: { [sheetAddress({ id: WAREHOUSE_ID })]: { items: LARGE_SHEET }, 'POST /api/stock-counts': RECORDED },
      async act(pages) {
        await pages.choose(WHO, USER);
        await chooseWarehouse(pages);
        for (const field of await pages.fields.all()) await field.fill('1');
        await pages.mainButton.tap();
        await pages.firstPartButton.tap();
      },
      landmark: REST_WAITS,
    },
    'a count under an id that is taken': { open: form, act: refused('recorded_differently'), landmark: /уже/i },
    'a recorded count': {
      open: form,
      answers: { 'POST /api/stock-counts': RECORDED },
      async act(pages) {
        await fill(pages);
        await press(pages);
      },
      landmark: shownShortage('0.8', '282.48'),
    },
    'a result with every difference': { open: result(FULL_COUNT_ID), landmark: shownShortage('0.8', '282.48') },
    'a result that has changed': { open: result(CHANGED_COUNT_ID), landmark: shownShortage('1.5', '375.00', 'l') },
    'a result that agrees': { open: result(AGREED_COUNT_ID), landmark: AGREES },
    'a result on its way': { open: result(FULL_COUNT_ID), prepare: (line) => line.hold(), landmark: LOADING },
    'a result without a server': { open: result(FULL_COUNT_ID), prepare: (line) => line.breakFor('questions', 'server silent'), landmark: SERVER_SILENT },
    'the stock with the way to the count': { open: (pages) => pages.open('stock'), landmark: START_COUNT },
    'the journal with a count': { open: (pages) => pages.open('journal'), landmark: /открыть итог/i },
  };

  for (const [name, { open, answers = {}, prepare, act, landmark }] of Object.entries(views)) {
    test(`readable at ${PHONE_WIDTH} px in both themes: ${name}`, async ({ page, pageLine, stock }) => {
      pageLine.answerWith({ ...FULL, ...answers });
      prepare?.(pageLine);
      const pages = pagesOf(stock, page);
      await open(pages);
      await act?.(pages, pageLine);
      await pages.expectText(landmark);

      const width = await measureWidth(page);
      expect.soft(width.viewportWidth, 'the page must use the width of the phone').toBe(PHONE_WIDTH);
      expect.soft(width.contentWidth, 'no horizontal scroll').toBeLessThanOrEqual(PHONE_WIDTH);
      expect.soft(width.cutTexts, 'no text outside of the screen').toEqual([]);
      expect.soft(await findSmallButtons(page), 'buttons smaller than 44x44').toEqual([]);
      for (const link of await pages.action(/посчитать товар|начальн[а-яё]+ остат|открыть итог/i).all()) {
        expect.soft((await link.boundingBox())?.height, 'also if it is a link').toBeGreaterThanOrEqual(MIN_BUTTON_SIZE);
      }
      for (const colorScheme of COLOR_SCHEMES) {
        await page.emulateMedia({ colorScheme });
        const contrasts = await measureTextContrast(page);
        expect.soft(contrasts.length, 'the page has text to measure').toBeGreaterThan(0);
        const low = contrasts.filter(({ ratio }) => ratio < MIN_CONTRAST);
        expect.soft(low, `text with low contrast in the ${colorScheme} theme`).toEqual([]);
        await test.info().attach(`${name}, ${colorScheme}`, { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });
      }
    });
  }
});
