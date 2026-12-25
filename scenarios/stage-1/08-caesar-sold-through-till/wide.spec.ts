import type { Page } from '@playwright/test';

import { FULL, FULL_SHIFT_ID, LONG_DISH, OPEN_SHIFT_ID } from '../../support/prepared-sales.js';
import { measureCardRows, measureEdges, measureWidth } from '../../support/readability.js';
import { DISH_OR_PREPARATION, SalesPages, shownCost } from '../../support/sales-pages.js';
import { expect, test } from '../../support/sales-system.js';

/** On a computer the pages of this ticket stand exactly below the header too, in every state. */
test.describe.configure({ mode: 'default', timeout: 60_000 });

const WIDTHS = [1024, 1440] as const;
/** Boxes may end on a part of a point. */
const TOLERANCE = 1.5;

async function expectBelowHeader(page: Page, what: string): Promise<void> {
  const { header, content } = await measureEdges(page);
  expect.soft(Math.abs(content.left - header.left), `${what}: left edges, ${content.left} and ${header.left}`).toBeLessThanOrEqual(TOLERANCE);
  expect.soft(Math.abs(content.right - header.right), `${what}: right edges, ${content.right} and ${header.right}`).toBeLessThanOrEqual(TOLERANCE);
  const rows = await measureCardRows(page);
  expect.soft(rows.length, `${what}: there are cards`).toBeGreaterThan(0);
  const narrow = rows.filter(({ left, right }) => Math.abs(left - header.left) > TOLERANCE || Math.abs(right - header.right) > TOLERANCE);
  expect.soft(narrow, `${what}: every card or row of cards is as wide as the header, ${header.left} to ${header.right}`).toEqual([]);
  const { viewportWidth, contentWidth, cutTexts } = await measureWidth(page);
  expect.soft(contentWidth, `${what}: no horizontal scroll`).toBeLessThanOrEqual(viewportWidth);
  expect.soft(cutTexts, `${what}: no text outside of the window`).toEqual([]);
  await test.info().attach(what, { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });
}

const PAGES: Readonly<Record<string, (pages: SalesPages) => Promise<void>>> = {
  async shifts(pages) {
    await pages.openShifts();
    await pages.expectText(shownCost('11605.80'));
  },
  async 'shifts/<id>'(pages) {
    await pages.openShift(FULL_SHIFT_ID);
    await pages.expectText(/касса исправила смену/i);
  },
  async 'shifts/<id> of today'(pages) {
    await pages.openShift(OPEN_SHIFT_ID);
    await pages.expectText(shownCost('620.00'));
  },
  async recipes(pages) {
    await pages.open('recipes');
    await pages.expectText(/перепелиными/);
  },
  async 'recipes/new'(pages) {
    await pages.open('recipes/new');
    await pages.choose(DISH_OR_PREPARATION, LONG_DISH);
    await expect(pages.portions).toBeVisible();
  },
  async stock(pages) {
    await pages.open('stock');
    await pages.expectText(/прода[а-яё]+ больше/i);
  },
  async journal(pages) {
    await pages.open('journal');
    await pages.expectText(/порци/i);
  },
};

for (const width of WIDTHS) {
  test.describe(`a window of ${width} px`, () => {
    test.use({ viewport: { width, height: 900 } });

    for (const [address, show] of Object.entries(PAGES)) {
      test(`/${address}: the content is as wide as the header`, async ({ page, pageLine, stock }) => {
        pageLine.answerWith(FULL);
        await show(new SalesPages(page, stock.system.webUrl));
        await expectBelowHeader(page, `${address}, ${width}`);
      });
    }

    test('one shift is no narrower while it loads, without a server and if nobody knows it', async ({ page, pageLine, stock }) => {
      const pages = new SalesPages(page, stock.system.webUrl);
      pageLine.answerWith(FULL);
      const release = pageLine.hold();
      await pages.openShift(FULL_SHIFT_ID);
      await pages.expectText(/загруж|получа|ждём|провер/i);
      await expectBelowHeader(page, `on its way, ${width}`);
      release();

      pageLine.breakFor('questions', 'server silent');
      await pages.openShift(FULL_SHIFT_ID);
      await pages.expectText(/сервер не отвечает/i);
      await expectBelowHeader(page, `without a server, ${width}`);
      pageLine.repair();

      pageLine.forgetAnswers();
      await pages.openShift('01990000-0000-4000-8000-00000000dead');
      await pages.expectText(/нет такой смены|такой смены нет|смена не найдена|не знает/i);
      await expectBelowHeader(page, `unknown, ${width}`);
    });
  });
}
