import type { Page } from '@playwright/test';

import { SERVER_SILENT } from '../../support/app-page.js';
import { openPage } from '../../support/open-page.js';
import { FULL, LONG_ITEM, LONG_SUPPLIER, NOTHING_ORDERED, SILENT_SUPPLIER, WAITING_ORDER, WAREHOUSE_NAME, WITHOUT_SUPPLIERS } from '../../support/prepared-purchases.js';
import { AS_AGREED, NOT_COME, OFF_AGREEMENT, ORDER, PurchasePages, shownOrdered, shownPrice, SUPPLIER } from '../../support/purchase-pages.js';
import { expect, test } from '../../support/purchases-system.js';
import { findNeedlessWraps, measureCardRows, measureEdges, measureWidth } from '../../support/readability.js';
import { ADVICE, PAGE_UPDATE_TIMEOUT_MS } from '../../support/status-page.js';
import { ITEM, WAREHOUSE, WHO } from '../../support/stock-pages.js';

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

async function expectColumns(pages: PurchasePages): Promise<void> {
  const { content } = await measureEdges(pages.page);
  const fields = await pages.main.locator('input:visible, select:visible, [role="combobox"]:visible').all();
  const boxes = (await Promise.all(fields.map((field) => field.boundingBox()))).filter((box) => box !== null);
  expect(boxes.length).toBeGreaterThanOrEqual(3);
  for (const { width } of boxes) expect.soft(width / (content.right - content.left), 'a part of the content').toBeLessThanOrEqual(WIDEST_FIELD);
  const neighbours = boxes.filter((one) => boxes.some((other) => other !== one && Math.abs(other.y - one.y) < 4 && other.x > one.x));
  expect(neighbours.length, 'fields stand side by side').toBeGreaterThan(0);
}

interface View {
  readonly answers?: Readonly<Record<string, unknown>>;
  readonly isForm?: boolean;
  readonly show: (pages: PurchasePages) => Promise<void>;
}
const VIEWS: Readonly<Record<string, View>> = {
  'purchases with every difference': {
    async show(pages) {
      await pages.openPurchases();
      await pages.expectText(AS_AGREED);
    },
  },
  'no purchases yet': {
    answers: NOTHING_ORDERED,
    async show(pages) {
      await pages.openPurchases();
      await pages.expectText(ADVICE);
    },
  },
  'purchases without suppliers': {
    answers: WITHOUT_SUPPLIERS,
    async show(pages) {
      await pages.openPurchases();
      await pages.expectText(/group:create/);
    },
  },
  'a new order': {
    isForm: true,
    async show(pages) {
      await pages.openPurchases('purchases/order');
      await pages.choose(SUPPLIER, LONG_SUPPLIER);
      await pages.fillOrderLine({ name: LONG_ITEM }, '10');
    },
  },
  'an order from a supplier without prices': {
    async show(pages) {
      await pages.openPurchases('purchases/order');
      await pages.choose(SUPPLIER, SILENT_SUPPLIER);
      await pages.expectText(/цен/i);
    },
  },
  'an agreed price': {
    isForm: true,
    async show(pages) {
      await pages.openPurchases('purchases/price');
      await pages.choose(SUPPLIER, LONG_SUPPLIER);
      await pages.choose(ITEM, LONG_ITEM);
      await pages.expectText(shownPrice('9999999.98'));
    },
  },
  'a recorded price': {
    answers: { 'POST /api/agreed-prices': { id: WAITING_ORDER.id } },
    async show(pages) {
      await pages.openPurchases('purchases/price');
      await pages.choose(WHO, 'Анна Волкова');
      await pages.choose(SUPPLIER, LONG_SUPPLIER);
      await pages.choose(ITEM, LONG_ITEM);
      await pages.price().fill('360');
      await pages.mainButton.click();
      await pages.expectText(/записан|сохранен|сохранён/i);
    },
  },
  'a receipt of an order with something missing': {
    isForm: true,
    async show(pages) {
      await pages.open('stock/receipt');
      await pages.choose(WAREHOUSE, WAREHOUSE_NAME);
      await pages.choose(ORDER, LONG_SUPPLIER);
      await pages.waitForBlock([shownOrdered('999999.999')]);
      await pages.removeLine(2);
      await pages.expectText(NOT_COME);
    },
  },
  'a receipt without an order': {
    isForm: true,
    async show(pages) {
      await pages.open('stock/receipt');
      await pages.expectText(OFF_AGREEMENT);
    },
  },
  'the stock': {
    async show(pages) {
      await pages.open('stock');
      await expect(pages.action(/закупки/i).first()).toBeVisible();
    },
  },
  'the journal': {
    async show(pages) {
      await pages.open('journal');
      await pages.expectText(shownPrice('351.5'));
    },
  },
};

for (const width of WIDTHS) {
  test.describe(`a window of ${width} px`, () => {
    test.use({ viewport: { width, height: 900 } });

    for (const [name, { answers, isForm, show }] of Object.entries(VIEWS)) {
      test(`everything is in its place: ${name}`, async ({ page, pageLine, stock }) => {
        pageLine.answerWith({ ...FULL, ...answers });
        const pages = new PurchasePages(page, stock.system.webUrl);
        await show(pages);
        await expectInPlace(page, name);
        if (isForm && width >= COLUMNS_FROM) await expectColumns(pages);
      });
    }

    test('everything is in its place: while it loads and without a server', async ({ page, pageLine, stock }) => {
      const pages = new PurchasePages(page, stock.system.webUrl);
      pageLine.answerWith(FULL);
      const release = pageLine.hold();
      await pages.openPurchases();
      await pages.expectText(/загруж|получа|ждём|провер/i);
      await expectInPlace(page, 'purchases on their way');
      release();
      pageLine.breakFor('questions', 'server silent');
      for (const address of ['purchases', 'purchases/order', 'purchases/price'] as const) {
        await openPage(page, `${pages.webUrl}${address}`);
        await expect(pages.purchaseHeading(address)).toBeVisible();
        await pages.expectText(SERVER_SILENT, PAGE_UPDATE_TIMEOUT_MS);
        await expectInPlace(page, `${address} without a server`);
      }
    });
  });
}
