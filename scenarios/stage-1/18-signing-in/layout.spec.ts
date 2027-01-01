import type { Page } from '@playwright/test';

import { Access } from '../../support/access.js';
import { expectMorning, headingOf, openSignedOut, ownMark, phoneField, newPassword, signInOnPage } from '../../support/access-pages.js';
import { expect, test } from '../../support/access-system.js';
import { openPage } from '../../support/open-page.js';
import { findSmallButtons, measureEdges, measureTextContrast, measureWidth, MIN_BUTTON_SIZE, MIN_CONTRAST, PHONE_WIDTH } from '../../support/readability.js';

/** S50 and S51 for the new pages: three widths and both themes. */
test.describe.configure({ mode: 'default', timeout: 120_000 });

const TOLERANCE = 1.5;

async function expectReadable(page: Page, name: string, width: number): Promise<void> {
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    const what = `${name}, ${colorScheme}`;
    const { viewportWidth, contentWidth, cutTexts } = await measureWidth(page);
    expect.soft(contentWidth, `${what}: no horizontal scroll`).toBeLessThanOrEqual(viewportWidth);
    expect.soft(cutTexts, what).toEqual([]);
    // Colours that change over a moment are measured when they are there.
    await expect.soft.poll(async () => (await measureTextContrast(page)).filter(({ ratio }) => ratio < MIN_CONTRAST), `${what}: contrast`).toEqual([]);
    if (width === PHONE_WIDTH) expect.soft(await findSmallButtons(page), `${what}: buttons`).toEqual([]);
    await test.info().attach(what, { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });
  }
}

for (const width of [PHONE_WIDTH, 1024, 1440]) {
  test(`«Вход», the invitation, «Вы» and «Сотрудники» at ${width} px, in both themes`, async ({ page, stock }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const access = new Access(stock.system);
    const owner = await access.hire({ name: 'Константин Константинопольский' });
    await access.makeOwner(owner.id);
    const invited = await access.addUser({ name: 'Анна-Мария Преображенская-Белозерская', position: 'помощник управляющего' });
    const { token } = await access.invite(invited.id);

    await openSignedOut(page, `${stock.system.webUrl}invite#${token}`);
    await expect(newPassword(page)).toBeVisible();
    await expectReadable(page, 'invitation', width);
    await openPage(page, stock.system.webUrl);
    await expect(phoneField(page)).toBeVisible();
    await expectReadable(page, 'sign-in', width);
    await signInOnPage(page, owner);
    await expectMorning(page);
    for (const [address, heading] of [['employees', 'Сотрудники'], ['me', 'Вы']] as const) {
      await openPage(page, `${stock.system.webUrl}${address}`);
      await expect(headingOf(page, heading)).toBeVisible();
      await expectReadable(page, address, width);
      const { width: mark = 0 } = (await ownMark(page).boundingBox()) ?? {};
      expect.soft(mark, 'the mark').toBeGreaterThanOrEqual(MIN_BUTTON_SIZE);
      if (width === PHONE_WIDTH) continue;
      const { header, content } = await measureEdges(page);
      expect.soft(Math.abs(content.left - header.left), `${address}: left edges`).toBeLessThanOrEqual(TOLERANCE);
      expect.soft(Math.abs(content.right - header.right), `${address}: right edges`).toBeLessThanOrEqual(TOLERANCE);
    }
  });
}
