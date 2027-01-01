import { randomUUID } from 'node:crypto';

import type { Page } from '@playwright/test';

import { addCopyOfRow } from '../../support/database.js';
import { Venue } from '../../support/morning-system.js';
import { openPage } from '../../support/open-page.js';
import { PartsPages } from '../../support/parts-pages.js';
import { expect, test } from '../../support/parts-system.js';
import { sellBelowZero } from '../../support/parts-things.js';
import { WAREHOUSE } from '../../support/stock-pages.js';
import type { StockSystem } from '../../support/stock-system.js';
import { ownName } from '../../support/structure-api.js';

/** The row «below zero» leads to the stock of the warehouse that it speaks about. */
test.describe.configure({ mode: 'default', timeout: 150_000 });

const pagesOf = (stock: StockSystem, page: Page) => new PartsPages(page, stock.system.webUrl);

test('the row of a city leads to this warehouse, also in a new tab and after a reload; another choice ends that', async ({ page, context, founder, trade, stock, day }) => {
  const city = await founder.city();
  const venue = new Venue(trade, { existing: await founder.venue({ cityId: city.id }) });
  const shop = venue.shop();
  const item = await sellBelowZero(shop, day);
  const other = { id: randomUUID(), name: ownName('Амбар') };
  addCopyOfRow(trade.container, 'rms.warehouses', other);
  const address = `${stock.system.webUrl}stock?warehouse=${shop.warehouse.id}`;

  const pages = pagesOf(stock, page);
  await pages.openPart('cities', city.id);
  await expect(pages.row(item.name)).toHaveAttribute('href', `/stock?warehouse=${shop.warehouse.id}`);
  await pages.row(item.name).click();
  await expect(page).toHaveURL(address);
  await expect.poll(() => pages.chosen(WAREHOUSE)).toContain(shop.warehouse.name);
  await pages.expectText(new RegExp(item.name));

  // This browser remembers another warehouse, and the address wins.
  await pages.choose(WAREHOUSE, other.name);
  await expect(page).toHaveURL(`${stock.system.webUrl}stock`);
  await pages.expectNoText(new RegExp(item.name));
  const tab = pagesOf(stock, await context.newPage());
  await openPage(tab.page, address);
  await expect.poll(() => tab.chosen(WAREHOUSE)).toContain(shop.warehouse.name);
  await tab.expectText(new RegExp(item.name));
  await openPage(tab.page, address);
  await expect.poll(() => tab.chosen(WAREHOUSE)).toContain(shop.warehouse.name);
  await expect(tab.page).toHaveURL(address);
});

test('an unknown warehouse in the address is as good as none', async ({ page, stock }) => {
  const pages = pagesOf(stock, page);
  await pages.open('stock');
  const usual = await pages.chosen(WAREHOUSE);
  for (const wrong of ['01990000-0000-4000-8000-00000000dead', 'склад']) {
    await openPage(page, `${stock.system.webUrl}stock?warehouse=${wrong}`);
    await expect(pages.heading('stock')).toBeVisible();
    await expect.poll(() => pages.chosen(WAREHOUSE)).toBe(usual);
    await pages.expectNoText(/нет такого склада|ошибк|не отвечает/i);
  }
});
