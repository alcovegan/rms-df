import type { Page } from '@playwright/test';

import { mappingOf } from '../../support/json.js';
import { cookingOf, take } from '../../support/kitchen-api.js';
import { KitchenPages, PREPARATION } from '../../support/kitchen-pages.js';
import { expect, type Kitchen, test } from '../../support/kitchen-system.js';
import { openPage } from '../../support/open-page.js';
import { measureEdges, measureWidth } from '../../support/readability.js';
import { documentLine, documentOf, minutesAgo, type Named } from '../../support/stock-api.js';
import { shownQuantity, WAREHOUSE, WHO } from '../../support/stock-pages.js';
import { ANNA } from '../../support/stock-system.js';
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

async function prepare(kitchen: Kitchen, page: Page): Promise<Prepared> {
  const { stock } = kitchen;
  const [oil, sauce] = await Promise.all([kitchen.goods('l'), kitchen.preparation()]);
  const recipe = await kitchen.recipe(sauce, '1', [take(oil, '1')]);
  const warehouse = stock.newWarehouse();
  const body = documentOf(warehouse, [documentLine(oil, '9', '250')], { happenedAt: minutesAgo(5) });
  await stock.record('goods_receipt', body);
  const cooked = await kitchen.api.sendCooking(cookingOf(warehouse, recipe, '2'), await stock.user());
  expect(mappingOf(cooked.body)).toMatchObject({ cost: '500' });
  return { pages: new KitchenPages(page, stock.system.webUrl), warehouse, sauce, receiptId: body.id };
}

async function expectBelowHeader(page: Page, what: string): Promise<void> {
  const { header, content } = await measureEdges(page);
  expect.soft(Math.abs(content.left - header.left), `${what}: left edges, ${content.left} and ${header.left}`).toBeLessThanOrEqual(TOLERANCE);
  expect.soft(Math.abs(content.right - header.right), `${what}: right edges, ${content.right} and ${header.right}`).toBeLessThanOrEqual(TOLERANCE);
  const { viewportWidth, contentWidth } = await measureWidth(page);
  expect.soft(contentWidth, `${what}: no horizontal scroll`).toBeLessThanOrEqual(viewportWidth);
}

/** What every page shows when everything is well. */
const PAGES: Readonly<Record<string, (prepared: Prepared, page: Page) => Promise<void>>> = {
  async stock({ pages, warehouse }) {
    await pages.open('stock');
    await pages.choose(WAREHOUSE, warehouse.name);
    await pages.expectText(shownQuantity('2'));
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

for (const width of WIDTHS) {
  test.describe(`a window of ${width} px`, () => {
    test.use({ viewport: { width, height: 900 } });

    for (const [address, show] of Object.entries(PAGES)) {
      test(`/${address}: the content is as wide as the header`, async ({ kitchen, page, stock }) => {
        const prepared = await prepare(kitchen, page);
        if (address === 'shifts') {
          const shift = trainingShift({ receipts: [receipt(1, line('Борщ', '450.5'))] });
          await stock.till.putShifts(shift);
          await stock.shifts.waitForShift(shift.number);
        }
        await show(prepared, page);

        await expectBelowHeader(page, 'the page');
        await test.info().attach(`${address}, ${width}`, { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });
      });
    }

    for (const address of ['stock/receipt', 'stock/cooking', 'recipes/new'] as const) {
      test(`/${address}: the width is used for columns and not for endless fields`, async ({ kitchen, page }) => {
        const prepared = await prepare(kitchen, page);
        await PAGES[address]?.(prepared, page);

        const { content } = await measureEdges(page);
        const fields = await prepared.pages.main.locator('input:visible, select:visible, [role="combobox"]:visible').all();
        const boxes = (await Promise.all(fields.map((field) => field.boundingBox()))).filter((box) => box !== null);
        expect(boxes.length).toBeGreaterThanOrEqual(3);
        for (const { width: own } of boxes) expect.soft(own / (content.right - content.left), 'a part of the content').toBeLessThanOrEqual(WIDEST_FIELD);
        const neighbours = boxes.filter((one) => boxes.some((other) => other !== one && Math.abs(other.y - one.y) < 4 && other.x > one.x));
        expect(neighbours.length, 'fields stand side by side').toBeGreaterThan(0);
      });
    }

    test('without a server it is no different', async ({ kitchen, page, pageLine, stock }) => {
      const { receiptId } = await prepare(kitchen, page);
      const pages = new KitchenPages(page, stock.system.webUrl);
      pageLine.breakFor('questions', 'server silent');
      for (const address of ['stock', 'stock/receipt', 'stock/cooking', 'recipes', 'recipes/new', 'journal'] as const) {
        await pages.open(address);
        await pages.expectText(/сервер не отвечает/i);
        await expectBelowHeader(page, `/${address} without a server`);
      }
      await pages.openCorrection(receiptId);
      await pages.expectText(/сервер не отвечает/i);
      await expectBelowHeader(page, 'the correction without a server');
      for (const address of ['shifts', 'system']) {
        await openPage(page, `${pages.webUrl}${address}`);
        await pages.expectText(/сервер не отвечает/i);
        await expectBelowHeader(page, `/${address} without a server`);
      }
    });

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
