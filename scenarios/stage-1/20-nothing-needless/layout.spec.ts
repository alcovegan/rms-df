import type { Page } from '@playwright/test';

import { Access } from '../../support/access.js';
import { findSmallButtons, measureEdges, measureTextContrast, measureWidth, MIN_CONTRAST, PHONE_WIDTH } from '../../support/readability.js';
import { forVenues } from '../../support/roles.js';
import { CLOSED, expectSettled, heading, openAs } from '../../support/roles-pages.js';
import { hireWithRoles } from '../../support/several-roles.js';
import { findLeftovers, navigationLinks, navigationNames } from '../../support/several-roles-pages.js';
import { expect, test } from '../../support/several-roles-system.js';

/**
 * The header with one item, three and all six at three widths and in both themes. No role of the table has exactly two.
 */
test.describe.configure({ mode: 'default', timeout: 240_000 });

const TOLERANCE = 1.5;

/** Nothing in the header lies on something else or outside of the window. */
function headerTroubles(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const header = document.querySelector('header');
    if (!header) return ['there is no header'];
    /** A paragraph is as wide as its line, and what stands beside its words lies on nothing. */
    const boxOf = (element: Element): DOMRect => {
      if (!element.matches('p')) return element.getBoundingClientRect();
      const words = document.createRange();
      words.selectNodeContents(element);
      return words.getBoundingClientRect();
    };
    const parts = [...header.querySelectorAll('a, p, button')]
      .filter((element) => element.checkVisibility({ visibilityProperty: true }))
      .map((element) => ({ name: element.textContent?.trim() ?? '', box: boxOf(element) }))
      .filter(({ box }) => box.width > 1 && box.height > 1);
    const width = document.documentElement.clientWidth;
    const found = parts.filter(({ box }) => box.left < -0.5 || box.right > width + 0.5).map(({ name }) => `${name} sticks out`);
    for (const [index, one] of parts.entries()) {
      for (const other of parts.slice(index + 1)) {
        const across = Math.min(one.box.right, other.box.right) - Math.max(one.box.left, other.box.left);
        const down = Math.min(one.box.bottom, other.box.bottom) - Math.max(one.box.top, other.box.top);
        if (across > 1 && down > 1) found.push(`${one.name} lies on ${other.name}`);
      }
    }
    return found;
  });
}

async function expectDeliberate(page: Page, what: string): Promise<void> {
  for (const width of [PHONE_WIDTH, 1024, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
      const here = `${what}, ${width} px, ${colorScheme}`;
      const { viewportWidth, contentWidth, cutTexts } = await measureWidth(page);
      expect.soft(contentWidth, `${here}: no horizontal scroll`).toBeLessThanOrEqual(viewportWidth);
      expect.soft(cutTexts, here).toEqual([]);
      expect.soft(await headerTroubles(page), here).toEqual([]);
      expect.soft(await findLeftovers(page), here).toEqual([]);
      await expect.soft.poll(async () => (await measureTextContrast(page)).filter(({ ratio }) => ratio < MIN_CONTRAST), `${here}: contrast`).toEqual([]);
      if (width === PHONE_WIDTH) expect.soft(await findSmallButtons(page), `${here}: buttons`).toEqual([]);
      else {
        const { header, content } = await measureEdges(page);
        expect.soft(Math.abs(content.left - header.left), `${here}: left edges`).toBeLessThanOrEqual(TOLERANCE);
        expect.soft(Math.abs(content.right - header.right), `${here}: right edges`).toBeLessThanOrEqual(TOLERANCE);
      }
      for (const link of await navigationLinks(page).all()) {
        const box = await link.boundingBox();
        expect.soft(Math.min(box?.width ?? 0, box?.height ?? 0), `${here}: an item is large enough`).toBeGreaterThanOrEqual(width === PHONE_WIDTH ? 44 : 1);
      }
      await test.info().attach(here, { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });
    }
  }
}

test('a buyer has the single item «Закупки», current also on «Приёмка», and the address of the system still works', async ({ page, stock, sites }) => {
  const access = new Access(stock.system);
  const person = await hireWithRoles(access, [forVenues('buyer', sites.x.venue)]);
  for (const address of ['purchases', 'stock/receipt']) {
    await openAs(page, person, stock.system.webUrl, address);
    await expectSettled(page);
    expect(await navigationNames(page), address).toEqual(['Закупки']);
    await expect(navigationLinks(page), address).toHaveAttribute('aria-current', /page|true/);
    await expectDeliberate(page, `one item: ${address}`);
  }
  await openAs(page, person, stock.system.webUrl, 'system');
  await expectSettled(page);
  await expect(heading(page, CLOSED)).toHaveCount(0);
  await expect(page.getByRole('main')).toContainText(/сервер/i);
  expect(await navigationNames(page)).toEqual(['Закупки']);
});

test('a brand manager has three items, on the morning and on «Рецептуры»', async ({ page, stock, sites }) => {
  const access = new Access(stock.system);
  const person = await hireWithRoles(access, [forVenues('brand_manager', sites.x.venue)]);
  for (const address of ['', 'recipes']) {
    await openAs(page, person, stock.system.webUrl, address);
    await expectSettled(page);
    expect(await navigationNames(page), address).toEqual(['Утро', 'Рецептуры', 'Смены']);
    await expectDeliberate(page, `three items: ${address || 'morning'}`);
  }
});

test('the owner has all of them, and an assistant a header without «Утро»', async ({ page, stock, sites }) => {
  const access = new Access(stock.system);
  await openAs(page, { token: await access.owner() }, stock.system.webUrl, 'recipes');
  await expectSettled(page);
  await expectDeliberate(page, 'all items');
  const person = await hireWithRoles(access, [forVenues('assistant_manager', sites.x.venue)]);
  await openAs(page, person, stock.system.webUrl, 'stock');
  await expectSettled(page);
  expect(await navigationNames(page)).toEqual(['Склад', 'Рецептуры', 'Журнал', 'Смены']);
  await expectDeliberate(page, 'an assistant');
});
