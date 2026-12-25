import type { Page } from '@playwright/test';

import { cookingOf, costOf, take } from '../../support/kitchen-api.js';
import { KitchenPages, PREPARATION } from '../../support/kitchen-pages.js';
import { expect, type Kitchen, test } from '../../support/kitchen-system.js';
import { openPage } from '../../support/open-page.js';
import { measureEdges, measureWidth } from '../../support/readability.js';
import { documentLine, documentOf, minutesAgo, type Named } from '../../support/stock-api.js';
import { shownQuantity, WAREHOUSE, WHO } from '../../support/stock-pages.js';
import { ANNA, CHICKEN } from '../../support/stock-system.js';
import { line, receipt, trainingShift } from '../../support/training-shifts.js';

/** On a computer the content stands exactly below the header on every page of RMS, the old ones too. */
test.describe.configure({ mode: 'default', timeout: 60_000 });

const WIDTHS = [1024, 1440] as const;
/** Boxes may end on a part of a point. */
const TOLERANCE = 1.5;
/** A field is not stretched over the window: at most this part of the content. */
const WIDEST_FIELD = 2 / 3;

interface Prepared {
  readonly pages: KitchenPages;
  readonly warehouse: Named;
  readonly sauce: Named;
  readonly receiptId: string;
}

/** For the pages that were there before this ticket: goods and nothing to cook. */
async function prepareGoods(kitchen: Kitchen, page: Page): Promise<Omit<Prepared, 'sauce'>> {
  const { stock } = kitchen;
  const warehouse = stock.newWarehouse();
  const body = documentOf(warehouse, [documentLine(await stock.item(CHICKEN), '9', '250')], { happenedAt: minutesAgo(5) });
  await stock.record('goods_receipt', body);
  return { pages: new KitchenPages(page, stock.system.webUrl), warehouse, receiptId: body.id };
}

async function prepare(kitchen: Kitchen, page: Page): Promise<Prepared> {
  const { stock } = kitchen;
  const [oil, sauce] = await Promise.all([kitchen.goods('l'), kitchen.preparation()]);
  const recipe = await kitchen.recipe(sauce, '1', [take(oil, '1')]);
  const warehouse = stock.newWarehouse();
  const body = documentOf(warehouse, [documentLine(oil, '9', '250')], { happenedAt: minutesAgo(5) });
  await stock.record('goods_receipt', body);
  const cooked = await kitchen.api.sendCooking(cookingOf(warehouse, recipe, '2'), await stock.user());
  expect(costOf(cooked)).toBe('500');
  return { pages: new KitchenPages(page, stock.system.webUrl), warehouse, sauce, receiptId: body.id };
}

async function expectBelowHeader(page: Page, what: string): Promise<void> {
  const { header, content } = await measureEdges(page);
  expect.soft(Math.abs(content.left - header.left), `${what}: left edges, ${content.left} and ${header.left}`).toBeLessThanOrEqual(TOLERANCE);
  expect.soft(Math.abs(content.right - header.right), `${what}: right edges, ${content.right} and ${header.right}`).toBeLessThanOrEqual(TOLERANCE);
  const { viewportWidth, contentWidth } = await measureWidth(page);
  expect.soft(contentWidth, `${what}: no horizontal scroll`).toBeLessThanOrEqual(viewportWidth);
}

/** The width is used for columns and not for endless fields. */
async function expectColumns(pages: KitchenPages): Promise<void> {
  const { content } = await measureEdges(pages.page);
  const fields = await pages.main.locator('input:visible, select:visible, [role="combobox"]:visible').all();
  const boxes = (await Promise.all(fields.map((field) => field.boundingBox()))).filter((box) => box !== null);
  expect(boxes.length).toBeGreaterThanOrEqual(3);
  for (const { width } of boxes) expect.soft(width / (content.right - content.left), 'a part of the content').toBeLessThanOrEqual(WIDEST_FIELD);
  const neighbours = boxes.filter((one) => boxes.some((other) => other !== one && Math.abs(other.y - one.y) < 4 && other.x > one.x));
  expect(neighbours.length, 'fields stand side by side').toBeGreaterThan(0);
}

/** What every page shows when everything is well. */
const OLD_PAGES: Readonly<Record<string, (prepared: Omit<Prepared, 'sauce'>, page: Page) => Promise<void>>> = {
  async stock({ pages, warehouse }) {
    await pages.open('stock');
    await pages.choose(WAREHOUSE, warehouse.name);
    await pages.expectText(shownQuantity('9'));
  },
  async 'stock/receipt'({ pages }) {
    await pages.open('stock/receipt');
    await expect(pages.mainButton).toBeVisible();
    await pages.addLine();
  },
  async 'stock/opening'({ pages }) {
    await pages.open('stock/opening');
    await expect(pages.mainButton).toBeVisible();
  },
  async journal({ pages, warehouse }) {
    await pages.open('journal');
    await pages.expectText(new RegExp(warehouse.name));
  },
  async shifts({ pages }, page) {
    await openPage(page, `${pages.webUrl}shifts`);
    await pages.expectText(/450,50 ₽/);
  },
  async system({ pages }, page) {
    await openPage(page, `${pages.webUrl}system`);
    await pages.expectText(/система работает/i);
  },
};

const NEW_PAGES: Readonly<Record<string, (prepared: Prepared, page: Page) => Promise<void>>> = {
  async 'stock/cooking'({ pages, warehouse, sauce }) {
    await pages.open('stock/cooking');
    await pages.choose(WAREHOUSE, warehouse.name);
    await pages.choose(PREPARATION, sauce.name);
    await pages.made.fill('1');
    await pages.expectText(shownQuantity('7', 'l'));
  },
  async 'stock/correction'({ pages, receiptId }) {
    await pages.openCorrection(receiptId);
    await expect(pages.price()).toBeVisible();
  },
  async recipes({ pages }) {
    await pages.open('recipes');
    await pages.expectText(/Соус «Цезарь»/);
  },
  async 'recipes/new'({ pages, sauce }) {
    await pages.open('recipes/new');
    await pages.choose(PREPARATION, sauce.name);
    await expect(pages.taken()).toHaveValue('1');
  },
};

for (const width of WIDTHS) {
  test.describe(`a window of ${width} px`, () => {
    test.use({ viewport: { width, height: 900 } });

    for (const [address, show] of Object.entries(OLD_PAGES)) {
      test(`/${address}: the content is as wide as the header`, async ({ kitchen, page, stock }) => {
        const prepared = await prepareGoods(kitchen, page);
        if (address === 'shifts') {
          const shift = trainingShift({ receipts: [receipt(1, line('Борщ', '450.5'))] });
          await stock.till.putShifts(shift);
          await stock.shifts.waitForShift(shift.number);
        }
        await show(prepared, page);

        await expectBelowHeader(page, 'the page');
        if (address === 'stock/receipt') await expectColumns(prepared.pages);
        await test.info().attach(`${address}, ${width}`, { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });
      });
    }

    for (const [address, show] of Object.entries(NEW_PAGES)) {
      test(`/${address}: the content is as wide as the header`, async ({ kitchen, page }) => {
        const prepared = await prepare(kitchen, page);
        await show(prepared, page);

        await expectBelowHeader(page, 'the page');
        if (address === 'stock/cooking' || address === 'recipes/new') await expectColumns(prepared.pages);
        await test.info().attach(`${address}, ${width}`, { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });
      });
    }

    for (const [which, addresses] of Object.entries({
      'the old pages': ['stock', 'stock/receipt', 'stock/opening', 'journal', 'shifts', 'system'],
      'the new pages': ['stock/cooking', 'recipes', 'recipes/new', 'stock/correction/01990000-0000-4000-8000-000000000001'],
    })) {
      test(`${which} without a server are no different`, async ({ page, pageLine, stock }) => {
        const pages = new KitchenPages(page, stock.system.webUrl);
        pageLine.breakFor('questions', 'server silent');
        for (const address of addresses) {
          await openPage(page, `${pages.webUrl}${address}`);
          await pages.expectText(/сервер не отвечает/i);
          if (which === 'the new pages') await expect(page.getByRole('heading', { level: 1 })).toHaveText(/приготовление|рецептур|исправление/i);
          await expectBelowHeader(page, `/${address} without a server`);
        }
      });
    }

    test('what has been recorded is shown as wide as the form', async ({ kitchen, page }) => {
      const { pages, warehouse, sauce } = await prepare(kitchen, page);
      await pages.open('stock/cooking');
      await pages.choose(WHO, ANNA);
      await pages.choose(WAREHOUSE, warehouse.name);
      await pages.choose(PREPARATION, sauce.name);
      await pages.made.fill('1');
      await pages.mainButton.click();
      await pages.waitForBlock([new RegExp(sauce.name), /250,00 ₽\/кг/]);
      await expectBelowHeader(page, 'a recorded cooking');
    });
  });
}
