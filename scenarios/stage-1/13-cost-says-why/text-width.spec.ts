import { openPage } from '../../support/open-page.js';
import { FULL, FULL_SHIFT, FULL_SHIFT_ID, OPEN_SHIFT_ID, UNKNOWN_COST_SHIFT } from '../../support/prepared-sales.js';
import { findNeedlessWraps } from '../../support/readability.js';
import { DISH_OR_PREPARATION, SalesPages } from '../../support/sales-pages.js';
import { expect, test } from '../../support/sales-system.js';
import { PAGE_UPDATE_TIMEOUT_MS } from '../../support/status-page.js';

/** A hint in three lines beside an empty half of a card looks broken. */
test.describe.configure({ mode: 'default', timeout: 60_000 });

const WIDTHS = [768, 1024, 1440] as const;
const SAME_SUMS = { ...FULL_SHIFT, versions: FULL_SHIFT.versions.map((version) => ({ ...version, receiptCount: 112, total: '84100' })) };

const PAGES: Readonly<Record<string, { readonly answers?: Readonly<Record<string, unknown>>; readonly show: (pages: SalesPages) => Promise<void> }>> = {
  'a shift with every problem and corrections': {
    answers: { [`/api/shifts/${FULL_SHIFT_ID}`]: SAME_SUMS },
    async show(pages) {
      await pages.openShift(FULL_SHIFT_ID);
      await pages.expectText(/касса исправила смену/i);
    },
  },
  'a shift with an unknown cost': {
    answers: { [`/api/shifts/${OPEN_SHIFT_ID}`]: UNKNOWN_COST_SHIFT },
    async show(pages) {
      await pages.openShift(OPEN_SHIFT_ID);
      await pages.expectText(/неизвестна/i);
    },
  },
  'a shift that nobody knows': {
    async show(pages) {
      await pages.openShift('01990000-0000-4000-8000-00000000dead');
      await pages.expectText(/нет такой смены|такой смены нет|смена не найдена|не знает/i);
    },
  },
  'the shifts': { show: (pages) => pages.openShifts().then(() => pages.expectText(/неполный/i)) },
  'the stock below zero': { show: (pages) => pages.open('stock').then(() => pages.expectText(/прода[а-яё]+ больше/i)) },
  'the stock of a new warehouse': {
    async show(pages) {
      await pages.open('stock');
      await pages.expectText(/начальный остаток/i);
    },
  },
  'a receipt': { show: (pages) => pages.open('stock/receipt').then(() => pages.expectText(/цена/i)) },
  'a cooking': { show: (pages) => pages.open('stock/cooking').then(() => pages.expectText(/приготов/i)) },
  'the recipes': { show: (pages) => pages.open('recipes').then(() => pages.expectText(/перепелиными/)) },
  'a new recipe': {
    async show(pages) {
      await pages.open('recipes/new');
      await pages.choose(DISH_OR_PREPARATION, 'Паста карбонара');
    },
  },
  'the journal': { show: (pages) => pages.open('journal').then(() => pages.expectText(/порци/i)) },
  'the state of the system': { show: (pages) => openPage(pages.page, `${pages.webUrl}system`).then(() => pages.expectText(/работа/i)) },
};
/** Asked from the running system, not put together here. */
const OWN_ANSWERS = new Set(['the stock of a new warehouse', 'the state of the system', 'a shift that nobody knows']);

for (const width of WIDTHS) {
  test.describe(`a window of ${width} px`, () => {
    test.use({ viewport: { width, height: 900 } });

    for (const [name, { answers, show }] of Object.entries(PAGES)) {
      test(`no text wraps beside an empty place: ${name}`, async ({ page, pageLine, stock }) => {
        if (!OWN_ANSWERS.has(name)) pageLine.answerWith({ ...FULL, ...answers });
        await show(new SalesPages(page, stock.system.webUrl));
        await test.info().attach(name, { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });
        expect(await findNeedlessWraps(page)).toEqual([]);
      });
    }

    test('no text wraps beside an empty place: a server that does not answer', async ({ page, pageLine, stock }) => {
      const pages = new SalesPages(page, stock.system.webUrl);
      pageLine.breakFor('questions', 'server silent');
      for (const address of ['stock', 'recipes', 'journal', 'system'] as const) {
        await openPage(page, `${pages.webUrl}${address}`);
        await pages.expectText(/сервер не отвечает/i, PAGE_UPDATE_TIMEOUT_MS);
        expect.soft(await findNeedlessWraps(page), address).toEqual([]);
      }
    });
  });
}
