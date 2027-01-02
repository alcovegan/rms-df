import type { Page } from '@playwright/test';

import { Access } from '../../support/access.js';
import { openPage } from '../../support/open-page.js';
import { findSmallButtons, measureEdges, measureTextContrast, measureWidth, MIN_CONTRAST, PHONE_WIDTH } from '../../support/readability.js';
import { forCities, hireWithRole } from '../../support/roles.js';
import { CLOSED, heading, NO_ROLE_YET, openAs } from '../../support/roles-pages.js';
import { expect, test } from '../../support/roles-system.js';

/** S50 and S51 for what is new: three widths and both themes, and the width of the header. */
test.describe.configure({ mode: 'default', timeout: 180_000 });

const TOLERANCE = 1.5;

async function expectReadable(page: Page, name: string, width: number): Promise<void> {
  await page.setViewportSize({ width, height: 800 });
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    const what = `${name}, ${width} px, ${colorScheme}`;
    const { viewportWidth, contentWidth, cutTexts } = await measureWidth(page);
    expect.soft(contentWidth, `${what}: no horizontal scroll`).toBeLessThanOrEqual(viewportWidth);
    expect.soft(cutTexts, what).toEqual([]);
    await expect.soft.poll(async () => (await measureTextContrast(page)).filter(({ ratio }) => ratio < MIN_CONTRAST), `${what}: contrast`).toEqual([]);
    if (width === PHONE_WIDTH) expect.soft(await findSmallButtons(page), `${what}: buttons`).toEqual([]);
    else {
      const { header, content } = await measureEdges(page);
      expect.soft(Math.abs(content.left - header.left), `${what}: left edges`).toBeLessThanOrEqual(TOLERANCE);
      expect.soft(Math.abs(content.right - header.right), `${what}: right edges`).toBeLessThanOrEqual(TOLERANCE);
    }
    await test.info().attach(what, { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });
  }
}

async function expectAtEveryWidth(page: Page, name: string): Promise<void> {
  for (const width of [PHONE_WIDTH, 1024, 1440]) await expectReadable(page, name, width);
}

test('«Роли пока нет», «Раздел вам не открыт», «Вы» and «Сотрудники» with roles are readable at three widths', async ({ page, stock, world }) => {
  const access = new Access(stock.system);
  const none = await hireWithRole(access, null);
  await openAs(page, none, stock.system.webUrl);
  await expect(page.getByRole('main')).toContainText(NO_ROLE_YET);
  await expectAtEveryWidth(page, 'no role');

  const brand = await hireWithRole(access, forCities('brand_manager', world.a1.city, world.b1.city), 'Анна-Мария Преображенская-Белозерская');
  await openAs(page, brand, stock.system.webUrl, 'stock');
  await expect(heading(page, CLOSED)).toBeVisible();
  await expectAtEveryWidth(page, 'closed');

  await openAs(page, world.manager, stock.system.webUrl, 'me');
  await expect(page.getByRole('main')).toContainText('Управляющий');
  await expect(page.getByRole('main')).toContainText(world.a1.venue.name);
  await expectAtEveryWidth(page, 'me');

  const owner = await hireWithRole(access, null);
  await access.makeOwner(owner.id);
  await openAs(page, owner, stock.system.webUrl, 'employees');
  const row = page.getByRole('main').getByRole('listitem').filter({ hasText: brand.name });
  await expect(row).toContainText('Бренд-менеджер');
  await expect(row).toContainText(world.b1.city.name);
  await expect(page.getByRole('main').getByRole('listitem').filter({ hasText: none.name })).toContainText('Роли нет');
  await expectAtEveryWidth(page, 'employees');

  await openPage(page, `${stock.system.webUrl}employees/${brand.id}`);
  await expect(page.getByRole('main')).toContainText('Где');
  await expect(page.getByRole('main').getByText('Весь город').first()).toBeVisible();
  await expectAtEveryWidth(page, 'form of a person');
});
