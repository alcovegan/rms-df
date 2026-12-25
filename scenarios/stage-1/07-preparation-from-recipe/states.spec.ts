import type { Page } from '@playwright/test';

import { DATABASE_DOWN, LOADING, SERVER_SILENT } from '../../support/app-page.js';
import { INGREDIENT, KitchenPages, PREPARATION } from '../../support/kitchen-pages.js';
import { expect, test } from '../../support/kitchen-system.js';
import type { PageLine } from '../../support/page-line.js';
import { findSmallButtons, measureTextContrast, measureWidth, MIN_CONTRAST, PHONE_WIDTH } from '../../support/readability.js';
import { ADVICE, PAGE_UPDATE_TIMEOUT_MS } from '../../support/status-page.js';
import { shownAverage, shownMoney, shownQuantity, WAREHOUSE, WHO } from '../../support/stock-pages.js';
import type { StockSystem } from '../../support/stock-system.js';

/** Every state of every new page (S50) and how it looks (S51). The answers of the server are put together here. */
test.describe.configure({ mode: 'default', timeout: 60_000 });

const NO_TROUBLE = /не отвечает|недоступн|ошибк/i;
const COLOR_SCHEMES = ['light', 'dark'] as const;

const RECEIPT_ID = '01990000-0000-7000-8000-000000000201';
const ADDRESSES = ['stock/cooking', 'recipes', 'recipes/new', 'correction'] as const;
type Address = (typeof ADDRESSES)[number];

const USER = { id: '01990000-0000-7000-8000-000000000001', name: 'Анна Волкова', position: 'управляющий' };
const WAREHOUSE_NAME = 'Склад пиццы на Речной';
const LONG_NAME = 'Масло оливковое нерафинированное первого холодного отжима, жестяная банка «Приозёрская»';
const LONG_SAUCE = 'Соус для пасты сливочно-грибной с трюфельным маслом по рецепту «Приозёрский»';
const id = (number: number) => `01990000-0000-7000-8000-0000000000${number}`;
const OIL = { id: id(11), name: LONG_NAME, unit: 'l', kind: 'goods' };
const EGG = { id: id(12), name: 'Яйцо', unit: 'piece', kind: 'goods' };
const SAUCE = { id: id(21), name: LONG_SAUCE, unit: 'kg', kind: 'preparation' };
const BARE = { id: id(22), name: 'Заправка для салата', unit: 'kg', kind: 'preparation' };

function rowOf(item: typeof OIL, quantity: string, cost: string, averagePrice: string | null) {
  const { id: stockItemId, ...facts } = item;
  return { stockItemId, ...facts, quantity, cost, averagePrice };
}
const ROWS = [rowOf(OIL, '999999.999', '9999999980000.00001', '9999999.99'), rowOf(SAUCE, '2.0004', '600.005', '299.94'), rowOf(EGG, '3', '36', '12.00')];

function recipe(number: number, validFrom: string, output: string, quantity: string) {
  return {
    id: id(number),
    validFrom,
    output,
    userName: 'Константин Константинопольский',
    recordedAt: '2026-01-01T00:00:00.000Z',
    ingredients: [OIL, EGG].map(({ id: stockItemId, ...facts }) => ({ stockItemId, ...facts, quantity })),
  };
}
const PREPARATIONS = {
  today: '2026-12-25',
  preparations: [
    { id: BARE.id, name: BARE.name, unit: 'kg', recipes: [] },
    { id: SAUCE.id, name: SAUCE.name, unit: 'kg', recipes: [recipe(33, '2099-02-01', '4', '7.7'), recipe(32, '2026-11-20', '999999.999', '5'), recipe(31, '2026-01-01', '3', '6.6')] },
  ],
};
/** Since ticket 08 the pages of the recipes ask for the dishes too. The states of the dishes are looked at there. */
const DISHES = { today: PREPARATIONS.today, dishes: [{ id: id(41), name: 'Салат «Цезарь»', brandName: 'Лукошко Пицца', price: '450', recipes: [recipe(42, '2026-01-01', '1', '0.15')] }] };
const NO_DISHES = { today: PREPARATIONS.today, dishes: [] };
const DOCUMENT = {
  id: RECEIPT_ID,
  kind: 'goods_receipt',
  version: 1,
  warehouseName: WAREHOUSE_NAME,
  happenedAt: '2026-12-24T09:42:00.000Z',
  userName: 'Константин Константинопольский',
  lines: [
    { lineNumber: 1, name: LONG_NAME, unit: 'l', quantity: '999999.999', price: '9999999.99' },
    { lineNumber: 2, name: 'Яйцо', unit: 'piece', quantity: '30', price: '12' },
  ],
};

const LISTS = {
  '/api/users': { users: [USER] },
  '/api/warehouses': { warehouses: [{ id: '019b7000-0000-7000-8000-000000000401', name: WAREHOUSE_NAME, venueName: 'Пицца на Речной' }] },
};
const FULL = {
  ...LISTS,
  '/api/stock-items': { stockItems: [OIL, EGG, SAUCE, BARE] },
  '/api/preparations': PREPARATIONS,
  '/api/dishes': DISHES,
  '/api/warehouses/*': { items: ROWS },
  '/api/documents/*': DOCUMENT,
};
/** A group M from before this ticket: people, warehouses and goods, but nothing to cook. */
const WITHOUT_PREPARATIONS = {
  ...FULL,
  '/api/stock-items': { stockItems: [OIL, EGG] },
  '/api/preparations': { today: PREPARATIONS.today, preparations: [] },
  '/api/dishes': NO_DISHES,
};
const WITHOUT_GROUP = {
  '/api/users': { users: [] },
  '/api/warehouses': { warehouses: [] },
  '/api/stock-items': { stockItems: [] },
  '/api/preparations': { today: PREPARATIONS.today, preparations: [] },
  '/api/dishes': NO_DISHES,
};

function pagesOf(stock: StockSystem, page: Page): KitchenPages {
  return new KitchenPages(page, stock.system.webUrl);
}

function openAt(pages: KitchenPages, address: Address): Promise<void> {
  return address === 'correction' ? pages.openCorrection(RECEIPT_ID) : pages.open(address);
}

/** The page shows its usual content. */
async function expectContent(pages: KitchenPages, address: Address): Promise<void> {
  if (address === 'recipes') await pages.waitForBlock([/трюфельным/, /Константинопольский/], PAGE_UPDATE_TIMEOUT_MS);
  else await expect(pages.mainButton).toBeVisible({ timeout: PAGE_UPDATE_TIMEOUT_MS });
}

test.describe('states', () => {
  for (const address of ADDRESSES) {
    test(`${address}: says that it is loading, and then shows what has come`, async ({ page, pageLine, stock }) => {
      pageLine.answerWith(FULL);
      const release = pageLine.hold();
      const pages = pagesOf(stock, page);
      await openAt(pages, address);
      await pages.expectText(LOADING);
      const loading = await pages.text();
      expect(loading).not.toMatch(NO_TROUBLE);
      expect(loading, 'nobody knows yet whether there is anything').not.toMatch(/пока нет|пусто|group:create|нет рецептуры/i);

      release();
      await expectContent(pages, address);
      await pages.expectNoText(/загружа/i);
      await pages.expectNoText(NO_TROUBLE);
    });

    for (const [trouble, text] of [
      ['server silent', SERVER_SILENT],
      ['proxy answers', SERVER_SILENT],
      ['database down', DATABASE_DOWN],
    ] as const) {
      test(`${address}: ${trouble}, the page says so, gives advice and recovers`, async ({ page, pageLine, stock }) => {
        pageLine.answerWith(FULL);
        pageLine.breakFor('questions', trouble);
        const pages = pagesOf(stock, page);
        await openAt(pages, address);
        await pages.expectText(text);
        expect(await pages.text()).toMatch(ADVICE);
        await pages.expectNoText(/пока нет|пусто|group:create|нет рецептуры/i);

        pageLine.repair();
        // Either the page asks again by itself or it has a button for it.
        const again = pages.main.getByRole('button', { name: /повтор|обнов|ещё раз/i });
        if (await again.isVisible()) await again.click();
        await expectContent(pages, address);
        await pages.expectNoText(text);
      });
    }
  }

  for (const address of ['stock/cooking', 'recipes', 'recipes/new'] as const) {
    for (const [what, answers] of Object.entries({ 'without a group': WITHOUT_GROUP, 'without preparations': WITHOUT_PREPARATIONS })) {
      test(`${address}: ${what} the page names the command that brings them`, async ({ page, pageLine, stock }) => {
        pageLine.answerWith(answers);
        const pages = pagesOf(stock, page);
        await pages.open(address);

        await pages.expectText(/pnpm group:create M/);
        await pages.expectNoText(NO_TROUBLE);
        await expect(pages.mainButton).toHaveCount(0);
      });
    }
  }
});

test('quantities have at most three places on the page, and a little is not nothing', async ({ page, pageLine, stock }) => {
  pageLine.answerWith({
    ...FULL,
    '/api/stock-items': { stockItems: [OIL, EGG, SAUCE, BARE] },
    '/api/warehouses/*': {
      items: [rowOf(OIL, '1234.5678999999', '1000', '0.81'), rowOf(EGG, '0.0004999999', '0.0000000001', '0.00'), rowOf(SAUCE, '0.0005', '1', '2000.00'), rowOf(BARE, '0', '0', null)],
    },
    '/api/preparations': { today: PREPARATIONS.today, preparations: [{ id: SAUCE.id, name: SAUCE.name, unit: 'kg', recipes: [recipe(31, '2026-01-01', '3', '0.001')] }] },
  });
  const pages = pagesOf(stock, page);
  await pages.open('stock');
  await pages.waitForBlock([/отжима/, shownQuantity('1234.568', 'l'), shownMoney('1000')]);
  await pages.waitForBlock([/Яйцо/, /меньше 0,001 шт/i]);
  await pages.waitForBlock([/трюфельным/, shownQuantity('0.001')]);
  const nothing = await pages.waitForBlock([/Заправка для салата/, shownQuantity('0')]);
  expect(nothing.text).not.toMatch(/меньше/i);

  // 0.001 x 1 / 3 is less than a gram, and 0.001 x 4 / 3 is 0.00133…
  await pages.open('stock/cooking');
  await pages.choose(WAREHOUSE, WAREHOUSE_NAME);
  await pages.choose(PREPARATION, LONG_SAUCE);
  await pages.made.fill('1');
  await pages.waitForBlock([/отжима/, /меньше 0,001 л/i]);
  await pages.made.fill('4');
  await pages.waitForBlock([/отжима/, shownQuantity('0.001', 'l'), shownQuantity('1234.568', 'l')]);
  await pages.expectNoText(/\d,\d{4}/);
});

/** One entry of every kind, the newest first. */
function journalOf(goods: string, sauce: string) {
  const line = { name: goods, unit: 'l', quantity: '0.6666666666' };
  const about = { warehouseName: WAREHOUSE_NAME, happenedAt: '2026-12-24T09:40:00.000Z' };
  const entry = (number: number, action: string, more: object) => ({ id: id(number), at: `2026-12-24T09:${number}:00.000Z`, userName: USER.name, action, ...more });
  return {
    entries: [
      entry(45, 'price_corrected', { ...about, documentId: RECEIPT_ID, lines: [{ ...line, quantity: '2', price: '370', previousPrice: '360' }] }),
      entry(44, 'cooking_recorded', { ...about, documentId: id(61), preparation: { name: sauce, unit: 'kg', quantity: '2' }, lines: [line] }),
      entry(43, 'recipe_recorded', { preparation: { name: 'Чесночное масло', unit: 'l', quantity: '3' }, validFrom: '2026-02-01', lines: [{ ...line, quantity: '4' }] }),
      entry(42, 'goods_receipt_recorded', { ...about, documentId: RECEIPT_ID, lines: [{ ...line, quantity: '2', price: '360' }] }),
    ],
  };
}

test('a journal of all kinds of entries, also of recipes, is told in words', async ({ page, pageLine, stock }) => {
  pageLine.answerWith({ ...FULL, '/api/audit-log': journalOf('Масло оливковое', 'Соус «Цезарь»') });
  const pages = pagesOf(stock, page);
  await pages.open('journal');

  await pages.waitForBlock([/исправ/i, shownQuantity('2', 'l'), /370 ₽/, /360 ₽/]);
  await pages.waitForBlock([/готов/i, /Соус «Цезарь»/, shownQuantity('2'), shownQuantity('0.667', 'l')]);
  const ofRecipe = await pages.waitForBlock([/рецептур/i, /Чесночное масло/, shownQuantity('3', 'l'), shownQuantity('4', 'l'), /1 февр|01\.02/i]);
  expect(ofRecipe.text, 'a recipe belongs to no warehouse').not.toMatch(/Склад пиццы|₽|undefined|Invalid|NaN/i);
  await expect(pages.correctionLink(RECEIPT_ID)).toBeVisible();
  await expect(pages.correctionLink(id(61))).toHaveCount(0);
  await pages.expectNoText(/[a-z]+_[a-z]+|undefined|Invalid|NaN|сервер не отвечает/i);
});

test.describe('S51: phone, contrast and themes', () => {
  test.use({
    viewport: { width: PHONE_WIDTH, height: 740 },
    isMobile: true,
    hasTouch: true,
    contextOptions: { reducedMotion: 'reduce' },
  });

  interface View {
    readonly address: Address | 'stock' | 'journal';
    readonly answers?: Readonly<Record<string, unknown>>;
    readonly prepare?: (line: PageLine) => unknown;
    /** What a person does before looking. */
    readonly act?: (pages: KitchenPages, line: PageLine) => Promise<void>;
    readonly landmark: RegExp;
  }

  const cook = async (pages: KitchenPages, quantity: string) => {
    await pages.choose(WHO, USER.name);
    await pages.choose(WAREHOUSE, WAREHOUSE_NAME);
    await pages.choose(PREPARATION, LONG_SAUCE);
    await pages.made.fill(quantity);
  };
  const correct = async (pages: KitchenPages) => {
    await pages.choose(WHO, USER.name);
    await pages.price().fill('9999999,98');
    await pages.mainButton.tap();
  };
  const cooked = { id: id(99), cost: '9999999979999.99', items: ROWS };
  const corrected = { id: id(98), items: ROWS.map((row) => ({ ...row, averagePriceBefore: row.averagePrice })) };
  const loud = (error: string, more: object = {}) => async (pages: KitchenPages, line: PageLine) => {
    await cook(pages, '1');
    line.refuseWith(409, { error, ...more });
    if (await pages.mainButton.isEnabled()) await pages.mainButton.tap();
  };

  const views: Record<string, View> = {
    'the stock with a preparation': { address: 'stock', landmark: /заготовка/i },
    'a cooking with everything there': { address: 'stock/cooking', act: (pages) => cook(pages, '1'), landmark: /меньше 0,001 л/i },
    'a cooking that lacks something': { address: 'stock/cooking', act: (pages) => cook(pages, '999999,999'), landmark: /не хватает/i },
    'a cooking without a recipe': { address: 'stock/cooking', act: (pages) => pages.choose(PREPARATION, BARE.name), landmark: /рецептур/i },
    'a cooking full of mistakes': {
      address: 'stock/cooking',
      act: async (pages) => {
        await pages.made.fill('1,5005');
        if (await pages.mainButton.isEnabled()) await pages.mainButton.tap();
      },
      landmark: /знак|запят|выберите/i,
    },
    'a recorded cooking': {
      address: 'stock/cooking',
      answers: { '/api/cookings': cooked },
      act: async (pages) => {
        await cook(pages, '1');
        await pages.mainButton.tap();
      },
      landmark: /₽\/кг/,
    },
    'a cooking without an answer': {
      address: 'stock/cooking',
      act: async (pages, line) => {
        await cook(pages, '1');
        line.breakFor('documents', 'server silent');
        await pages.mainButton.tap();
      },
      landmark: /не отвечает|нет ответа|нет связи/i,
    },
    'a refused cooking': {
      address: 'stock/cooking',
      act: loud('not_enough', { shortages: [{ stockItemId: OIL.id, name: OIL.name, unit: 'l', needed: '1234567.6666666666', available: '0.0000000001' }] }),
      landmark: /не хват/i,
    },
    'a cooking by a recipe that has changed': { address: 'stock/cooking', act: loud('recipe_changed'), landmark: /рецептур/i },
    'the recipes with all versions': {
      address: 'recipes',
      act: async (pages) => {
        await pages.reveal(/7,7 л/);
        await pages.reveal(/6,6 л/);
      },
      landmark: /999 999,999 кг/,
    },
    'a new recipe that begins with the one in force': {
      address: 'recipes/new',
      act: async (pages) => {
        await pages.choose(WHO, USER.name);
        await pages.choose(PREPARATION, LONG_SAUCE);
        await pages.addIngredient();
        await pages.fillIngredient({ name: BARE.name }, '999999,999', 2);
      },
      landmark: /сколько взять/i,
    },
    'a new recipe full of mistakes': {
      address: 'recipes/new',
      act: async (pages) => {
        await pages.output.fill('-1');
        await pages.taken().fill('1,5005');
        if (await pages.mainButton.isEnabled()) await pages.mainButton.tap();
        await expect(pages.choice(INGREDIENT)).toBeVisible();
      },
      landmark: /знак|запят/i,
    },
    'a correction': { address: 'correction', landmark: /Приозёрская/ },
    'a recorded correction': { address: 'correction', answers: { [`/api/goods-receipts/*`]: corrected }, act: correct, landmark: shownAverage('299.94') },
    'the cooking without a server': { address: 'stock/cooking', prepare: (line) => line.breakFor('questions', 'server silent'), landmark: SERVER_SILENT },
    'the recipes without a database': { address: 'recipes', prepare: (line) => line.breakFor('questions', 'database down'), landmark: DATABASE_DOWN },
    'the recipes on their way': { address: 'recipes', prepare: (line) => line.hold(), landmark: LOADING },
    'the journal with entries of all kinds': { address: 'journal', answers: { '/api/audit-log': journalOf(LONG_NAME, LONG_SAUCE) }, landmark: /370 ₽/ },
    'a correction after somebody else’s': {
      address: 'correction',
      act: async (pages, line) => {
        line.refuseWith(409, { error: 'changed_meanwhile' });
        await correct(pages);
      },
      landmark: /уже|измени|исправил/i,
    },
    'nothing to correct': { address: 'correction', answers: { '/api/documents/*': { ...DOCUMENT, kind: 'cooking', preparation: { name: LONG_SAUCE, unit: 'kg', quantity: '2' }, lines: [{ lineNumber: 1, name: LONG_NAME, unit: 'l', quantity: '1' }] } }, landmark: /нет|нельзя/i },
    'no preparations': { address: 'recipes', answers: WITHOUT_PREPARATIONS, landmark: /group:create/ },
  };

  for (const [name, { address, answers = {}, prepare, act, landmark }] of Object.entries(views)) {
    test(`readable at ${PHONE_WIDTH} px in both themes: ${name}`, async ({ page, pageLine, stock }) => {
      pageLine.answerWith({ ...FULL, ...answers });
      prepare?.(pageLine);
      const pages = pagesOf(stock, page);
      if (address === 'correction') await pages.openCorrection(RECEIPT_ID);
      else await pages.open(address);
      await act?.(pages, pageLine);
      await pages.expectText(landmark);

      const width = await measureWidth(page);
      expect.soft(width.viewportWidth, 'the page must use the width of the phone').toBe(PHONE_WIDTH);
      expect.soft(width.contentWidth, 'no horizontal scroll').toBeLessThanOrEqual(PHONE_WIDTH);
      expect.soft(width.cutTexts, 'no text outside of the screen').toEqual([]);
      expect.soft(await findSmallButtons(page), 'buttons smaller than 44x44').toEqual([]);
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
