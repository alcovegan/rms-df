import type { Page } from '@playwright/test';

import { shownFound } from '../../support/count-pages.js';
import { shownPercent } from '../../support/morning-pages.js';
import { PurchasePages } from '../../support/purchase-pages.js';
import { MIN_BUTTON_SIZE, PHONE_WIDTH } from '../../support/readability.js';
import { LONG_LIST_UPDATE_TIMEOUT_MS } from '../../support/shortages-pages.js';
import { WHO } from '../../support/stock-pages.js';
import { ANNA } from '../../support/stock-system.js';
import { CORRECT_IT_FIRST, shownNewPrice, ToDealWithPages } from '../../support/to-deal-with-pages.js';
import { type Desk, expect, test } from '../../support/to-deal-with-system.js';

/** 38 600 roubles were typed instead of 386. Nobody has to sign that: the row leads to the correction of the receipt. */
test.describe.configure({ mode: 'default', timeout: 90_000 });
test.use({ viewport: { width: PHONE_WIDTH, height: 740 }, isMobile: true, hasTouch: true, timezoneId: 'Europe/Moscow' });

/** Chicken at 340, at 350, and 10 kg of it with a wrong price in the second line of the last receipt. */
async function mistype(desk: Desk) {
  const { shop } = desk;
  const [chicken, salt] = [await shop.goods(), await shop.goods()];
  await shop.receive([[chicken, '10', '340']], 180);
  await shop.receive([[chicken, '10', '350']], 120);
  const last = await shop.receive([[salt, '1', '50'], [chicken, '10', '38600']], 60);
  return { chicken, last };
}

/** Types the price on the page of the correction and sends it. */
async function correctOn(page: Page, desk: Desk, price: string): Promise<void> {
  const correction = new PurchasePages(page, desk.shop.trade.stock.system.webUrl);
  await correction.choose(WHO, ANNA);
  await expect(correction.price(1)).toHaveValue(/^38\s?600$/);
  await correction.price(1).fill(price);
  await correction.mainButton.tap();
  await correction.expectText(/исправлена/i);
}

for (const [what, price, isStillDearer] of [
  ['386, as it was meant: the row is there with the right numbers', '386', true],
  ['352, as it was meant: there was no rise at all, and the row is gone', '352', false],
] as const) {
  test(`«Исправить цену» beside the row leads to the last receipt and chooses nothing. Corrected to ${what}`, async ({ page, desk, pageLine }) => {
    const { chicken, last } = await mistype(desk);
    const pages = new ToDealWithPages(page, desk.shop.trade.stock.system.webUrl);
    await pages.openRises();
    await pages.waitForBlock([new RegExp(chicken.name), shownNewPrice('350', '38600')]);
    await pages.expectText(CORRECT_IT_FIRST);
    const link = pages.correctionOf(last);
    await link.scrollIntoViewIfNeeded();
    const box = await link.boundingBox();
    expect(Math.min(box?.width ?? 0, box?.height ?? 0), 'large enough for a thumb').toBeGreaterThanOrEqual(MIN_BUTTON_SIZE);
    await link.tap();

    await expect(page).toHaveURL(`${desk.shop.trade.stock.system.webUrl}stock/correction/${last}`);
    await expect(pages.correctionHeading).toBeVisible();
    await page.goBack();
    await expect(pages.risesHeading).toBeVisible();
    await expect(pages.checkbox(chicken), 'whoever only wants to correct has chosen nothing').not.toBeChecked();
    await pages.expectNoChoice();
    await pages.correctionOf(last).tap();
    await expect(pages.correctionHeading).toBeVisible();
    await correctOn(page, desk, price);

    await page.goBack();
    await expect(pages.risesHeading).toBeVisible();
    if (isStillDearer) {
      const row = await pages.waitForBlock([new RegExp(chicken.name), shownNewPrice('350', '386'), shownPercent('10.3'), shownFound('360')], LONG_LIST_UPDATE_TIMEOUT_MS);
      expect(row.text).not.toMatch(/38 600/);
      expect(await desk.shownRise(chicken)).toMatchObject({ percent: '10.3', lastReceiptId: last });
    } else {
      await expect(pages.checkbox(chicken)).toHaveCount(0, { timeout: LONG_LIST_UPDATE_TIMEOUT_MS });
      expect((await desk.shown()).priceRises).toEqual([]);
    }
    expect(pageLine.sent.map(({ path }) => path)).toEqual([`/api/goods-receipts/${last}/corrections`]);
  });
}
