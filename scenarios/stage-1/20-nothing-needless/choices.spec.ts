import type { Locator, Page } from '@playwright/test';

import { Access } from '../../support/access.js';
import { openPage } from '../../support/open-page.js';
import { forCities, forVenues, type Named } from '../../support/roles.js';
import { expectSettled, openAs } from '../../support/roles-pages.js';
import { hireWithRoles } from '../../support/several-roles.js';
import { optionsOf } from '../../support/several-roles-pages.js';
import { expect, test } from '../../support/several-roles-system.js';

/** Every choice of a warehouse has those where the person may do just this, and the buttons follow the warehouse. */
test.describe.configure({ mode: 'default', timeout: 240_000 });
test.use({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true });

const warehouseField = (page: Page): Locator => page.getByRole('main').getByRole('combobox', { name: 'Склад' });

async function expectOffers(page: Page, warehouses: readonly Named[], what: string): Promise<void> {
  await expectSettled(page);
  const offered = await optionsOf(warehouseField(page));
  expect.soft(offered, `${what}: ${offered.join(', ')}`).toHaveLength(warehouses.length);
  for (const { name } of warehouses) expect.soft(offered.filter((option) => option.includes(name)), `${what}: ${name}`).toHaveLength(1);
}

async function choose(page: Page, { name }: Named): Promise<void> {
  const field = warehouseField(page);
  const value = await field.locator('option', { hasText: name }).getAttribute('value');
  await field.selectOption(value ?? name);
  await expectSettled(page);
}

test('a manager here and a buyer of the city: a receipt goes into both venues, everything else into the own one, and its order only there', async ({ page, stock, sites }) => {
  const access = new Access(stock.system);
  const { x, y } = sites;
  const person = await hireWithRoles(access, [forVenues('manager', x.venue), forCities('buyer', x.city)]);
  const own = [x.warehouse, x.office];
  await openAs(page, person, stock.system.webUrl, 'stock/receipt');
  await expectOffers(page, [...own, y.warehouse, y.office], 'receipt');
  const order = page.getByRole('main').getByRole('combobox', { name: 'По заказу' });
  // The field itself is there also without orders, with «without an order» alone: what is offered is counted.
  await choose(page, x.warehouse);
  await expect(order.locator('option').nth(1), 'the order of the own venue').toHaveCount(1);
  await choose(page, y.warehouse);
  await expect(order.locator('option').nth(1), 'an order that is not seen').toHaveCount(0);
  for (const address of ['stock', 'stock/count', 'stock/opening', 'stock/cooking', 'purchases/order']) {
    // The warehouse of the venue where only a receipt may be recorded has been remembered: here it is as an unknown one.
    await openPage(page, `${stock.system.webUrl}${address}`);
    await expectOffers(page, own, address);
    await expect.soft(page.getByRole('main'), address).not.toContainText(y.warehouse.name);
  }
});

test('the buttons of «Склад» are those that work for the shown warehouse, and change with it', async ({ page, stock, sites }) => {
  const access = new Access(stock.system);
  const { x, y, z } = sites;
  const person = await hireWithRoles(access, [forVenues('manager', x.venue), forVenues('assistant_manager', y.venue)]);
  const button = (name: string) => page.getByRole('main').getByRole('link', { name, exact: true }).or(page.getByRole('main').getByRole('button', { name, exact: true }));
  const expectButtons = async (isOwn: boolean) => {
    await expect(button('Принять товар').first()).toBeVisible();
    await expect(button('Закупки').first()).toBeVisible();
    for (const name of ['Посчитать товар', 'Приготовить', 'Ввести начальный остаток']) {
      if (isOwn) await expect.soft(button(name).first(), name).toBeVisible();
      else await expect.soft(button(name), name).toHaveCount(0);
    }
  };
  await openAs(page, person, stock.system.webUrl, 'stock');
  await expectOffers(page, [x.warehouse, x.office, y.warehouse, y.office], 'stock');
  await choose(page, x.warehouse);
  await expectButtons(true);
  await choose(page, y.warehouse);
  await expectButtons(false);
  await choose(page, x.warehouse);
  await expectButtons(true);
  // One in the address that is not in the list is as an unknown one.
  await openPage(page, `${stock.system.webUrl}stock?warehouse=${z.warehouse.id}`);
  await expectSettled(page);
  await expect(warehouseField(page)).toBeVisible();
  expect(await page.content()).not.toContain(z.warehouse.name);
});

test('shortages and dearer goods have a box only where the person may decide, the others stand there without one', async ({ page, stock, sites }) => {
  const access = new Access(stock.system);
  const { x, y } = sites;
  // The manager decides about the stock, the purchasing manager about suppliers.
  const person = await hireWithRoles(access, [forVenues('manager', x.venue), forVenues('purchasing_manager', y.venue)]);
  for (const [address, may, mayNot] of [['shortages', x, y], ['price-rises', y, x]] as const) {
    await openAs(page, person, stock.system.webUrl, address);
    await expectSettled(page);
    const main = page.getByRole('main');
    await expect(main.getByRole('checkbox', { name: may.item.name }), `${address}: may`).toHaveCount(1);
    await expect(main, address).toContainText(mayNot.item.name);
    await expect(main.getByRole('checkbox', { name: mayNot.item.name }), `${address}: may not`).toHaveCount(0);
    await expect(main.getByRole('button', { name: /отметить разобранными/i }), address).toBeVisible();
  }
});
