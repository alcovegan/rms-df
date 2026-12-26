import type { Page } from '@playwright/test';

import { LOADING, SERVER_SILENT } from '../../support/app-page.js';
import { AGREES, CountPages, shownShortage, START_COUNT } from '../../support/count-pages.js';
import { AGREED_COUNT_ID, CHANGED_COUNT_ID, EMPTY_SHEET, FULL, FULL_COUNT_ID, LONG_ITEM, WAREHOUSE_NAME } from '../../support/prepared-counts.js';
import { findNeedlessWraps, measureCardRows, measureEdges, measureWidth } from '../../support/readability.js';
import { PAGE_UPDATE_TIMEOUT_MS } from '../../support/status-page.js';
import { expect, test } from '../../support/stock-counts-system.js';
import { WAREHOUSE } from '../../support/stock-pages.js';

/** On a tablet and a computer: everything exactly below the header, and no text in two lines beside an empty place. */
test.describe.configure({ mode: 'default', timeout: 60_000 });

const WIDTHS = [768, 1024, 1440] as const;
/** From here on the fields of a form stand side by side. */
const COLUMNS_FROM = 1024;
/** Boxes may end on a part of a point. */
const TOLERANCE = 1.5;
/** A field is not stretched over the window: at most this part of the content. */
const WIDEST_FIELD = 2 / 3;

async function expectInPlace(page: Page, what: string): Promise<void> {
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
  expect.soft(await findNeedlessWraps(page), `${what}: no text wraps beside an empty place`).toEqual([]);
  await test.info().attach(what, { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });
}

/** Who counts and where stand side by side, and no field is as wide as the window. */
async function expectColumns(pages: CountPages): Promise<void> {
  const { content } = await measureEdges(pages.page);
  const fields = await pages.main.locator('input:visible, select:visible, [role="combobox"]:visible').all();
  const boxes = (await Promise.all(fields.map((field) => field.boundingBox()))).filter((box) => box !== null);
  for (const { width } of boxes) expect.soft(width / (content.right - content.left), 'a part of the content').toBeLessThanOrEqual(WIDEST_FIELD);
  const neighbours = boxes.filter((one) => boxes.some((other) => other !== one && Math.abs(other.y - one.y) < 4 && other.x > one.x));
  expect(neighbours.length, 'fields stand side by side').toBeGreaterThan(0);
}

interface View {
  readonly answers?: Readonly<Record<string, unknown>>;
  readonly isForm?: boolean;
  readonly show: (pages: CountPages) => Promise<void>;
}
const VIEWS: Readonly<Record<string, View>> = {
  'the count': {
    isForm: true,
    async show(pages) {
      await pages.openCount();
      await pages.choose(WAREHOUSE, WAREHOUSE_NAME);
      await pages.field({ name: LONG_ITEM }).fill('3,2');
    },
  },
  'an empty sheet': {
    answers: EMPTY_SHEET,
    async show(pages) {
      await pages.openCount();
      await pages.choose(WAREHOUSE, WAREHOUSE_NAME);
      await pages.expectText(/начальн[а-яё]+ остат/i);
    },
  },
  'a result with every difference': {
    async show(pages) {
      await pages.openResult(FULL_COUNT_ID);
      await pages.expectText(shownShortage('0.8', '282.48'));
    },
  },
  'a result that has changed': {
    async show(pages) {
      await pages.openResult(CHANGED_COUNT_ID);
      await pages.expectText(shownShortage('1.5', '375.00', 'l'));
    },
  },
  'a result that agrees': {
    async show(pages) {
      await pages.openResult(AGREED_COUNT_ID);
      await pages.expectText(AGREES);
    },
  },
  'the stock': {
    async show(pages) {
      await pages.open('stock');
      await expect(pages.action(START_COUNT).first()).toBeVisible();
    },
  },
  'the journal': {
    async show(pages) {
      await pages.open('journal');
      await pages.expectText(/открыть итог/i);
    },
  },
};

for (const width of WIDTHS) {
  test.describe(`a window of ${width} px`, () => {
    test.use({ viewport: { width, height: 900 } });

    for (const [name, { answers, isForm, show }] of Object.entries(VIEWS)) {
      test(`everything is in its place: ${name}`, async ({ page, pageLine, stock }) => {
        pageLine.answerWith({ ...FULL, ...answers });
        const pages = new CountPages(page, stock.system.webUrl);
        await show(pages);
        await expectInPlace(page, name);
        if (isForm && width >= COLUMNS_FROM) await expectColumns(pages);
      });
    }

    test('everything is in its place: while it loads and without a server', async ({ page, pageLine, stock }) => {
      const pages = new CountPages(page, stock.system.webUrl);
      pageLine.answerWith(FULL);
      const release = pageLine.hold();
      await pages.openCount();
      await pages.expectText(LOADING);
      await expectInPlace(page, 'the count on its way');
      release();
      pageLine.breakFor('questions', 'server silent');
      for (const open of [() => pages.openCount(), () => pages.openResult(FULL_COUNT_ID)]) {
        await open();
        await pages.expectText(SERVER_SILENT, PAGE_UPDATE_TIMEOUT_MS);
        await expectInPlace(page, 'without a server');
      }
    });
  });
}
