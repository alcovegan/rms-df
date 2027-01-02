import type { Page } from '@playwright/test';

import { Access, PASSWORD, tokenOfReply } from '../../support/access.js';
import { openPage } from '../../support/open-page.js';
import { EVERY_ROLE, forVenues, ROLE_TITLES } from '../../support/roles.js';
import { CLOSED_TO_YOU, expectSettled, NOT_ACCEPTED, openAs } from '../../support/roles-pages.js';
import { addWithRoles, changeRoles, hireWithRoles, rolesInList } from '../../support/several-roles.js';
import { ADD_ROLE, addRoleBlock, CHOOSE_PLACE, CHOOSE_ROLE, fillRoleBlock, navigationNames, optionsOf, REMOVE_ROLE, roleBlocks, roleChoice, saveButton, WITHOUT_ROLE } from '../../support/several-roles-pages.js';
import { expect, test } from '../../support/several-roles-system.js';
import { ITEM, StockPages, WAREHOUSE } from '../../support/stock-pages.js';

/** The form of a person with several roles, and what an open page does when they change. */
test.describe.configure({ mode: 'default', timeout: 240_000 });
test.use({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true });

const comeBack = (page: Page) => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));

test('a block for each role: mistakes stand at their block, a taken role is not offered again, and the lists and the journal tell all', async ({ page, stock, sites }) => {
  const access = new Access(stock.system);
  const { x, y } = sites;
  const owner = await access.owner();
  const person = await addWithRoles(access, []);
  await openAs(page, { token: owner }, stock.system.webUrl, `employees/${person.id}`);
  const main = page.getByRole('main');
  await expect(main).toContainText(WITHOUT_ROLE);
  await expect(main.getByRole('button', { name: REMOVE_ROLE })).toHaveCount(0);

  const first = await addRoleBlock(page);
  await expect(roleChoice(first)).toHaveValue('');
  await expect(roleChoice(first).locator('option:checked')).toHaveText(CHOOSE_ROLE);
  await saveButton(page).tap();
  await expect(first.locator('p').filter({ hasText: /выберите/i }).first()).toBeVisible();
  await fillRoleBlock(first, ROLE_TITLES.manager, x.venue.name);

  const second = await addRoleBlock(page);
  expect(await optionsOf(roleChoice(second))).not.toContain(ROLE_TITLES.manager);
  await roleChoice(second).selectOption({ label: ROLE_TITLES.buyer });
  await second.getByRole('radio', { name: /выбрать/i }).check();
  await saveButton(page).tap();
  await expect(second.locator('p').filter({ hasText: CHOOSE_PLACE })).toBeVisible();
  await expect(first.locator('p').filter({ hasText: CHOOSE_PLACE })).toHaveCount(0);
  expect(await optionsOf(roleChoice(first))).not.toContain(ROLE_TITLES.buyer);
  expect(await rolesInList(access, owner, person)).toEqual([]);

  // All seven and no more.
  const rest = EVERY_ROLE.filter((role) => role !== 'owner' && role !== 'manager' && role !== 'buyer');
  for (const role of rest) await roleChoice(await addRoleBlock(page)).selectOption({ label: ROLE_TITLES[role] });
  await expect(main.getByRole('button', { name: ADD_ROLE })).toHaveCount(0);
  const remove = main.getByRole('button', { name: REMOVE_ROLE });
  for (let count = 7; count > 2; count -= 1) {
    await remove.last().tap();
    await expect(remove).toHaveCount(count - 1);
  }
  await expect(main.getByRole('button', { name: ADD_ROLE })).toBeVisible();

  const again = (await roleBlocks(page))[1];
  if (!again) throw new Error('The second block is gone');
  await again.getByRole('checkbox', { name: y.venue.name }).check();
  await saveButton(page).tap();
  await expect.poll(async () => (await rolesInList(access, owner, person))?.map(({ role }) => role)).toEqual(['buyer', 'manager']);

  await openPage(page, `${stock.system.webUrl}employees`);
  const row = main.getByRole('listitem').filter({ hasText: person.name });
  for (const text of [ROLE_TITLES.manager, x.venue.name, ROLE_TITLES.buyer, y.venue.name]) await expect(row).toContainText(text);
  await openPage(page, `${stock.system.webUrl}journal`);
  await expect(main).toContainText(`${person.name}: роль «Закупщик», ${y.venue.name}`);
  await expect(main).toContainText(`${person.name}: роль «Управляющий», ${x.venue.name}`);

  const { token } = await access.invite(person.id, owner);
  const accepted = await access.accept(token, PASSWORD);
  await openAs(page, { token: tokenOfReply(accepted) }, stock.system.webUrl, 'me');
  for (const text of [ROLE_TITLES.manager, x.venue.name, ROLE_TITLES.buyer, y.venue.name]) await expect(main).toContainText(text);

  // Taking one of them is told too.
  await changeRoles(access, person, [forVenues('manager', x.venue)], [forVenues('buyer', y.venue), forVenues('manager', x.venue)]);
  await openAs(page, { token: owner }, stock.system.webUrl, 'journal');
  await expect(main).toContainText('роль «Закупщик» снята');
});

test('roles that were changed while the form was open: nothing is written over them, and the form shows what is there now', async ({ page, stock, sites }) => {
  const access = new Access(stock.system);
  const { x, y } = sites;
  const owner = await access.owner();
  const person = await addWithRoles(access, [forVenues('manager', x.venue)]);
  await openAs(page, { token: owner }, stock.system.webUrl, `employees/${person.id}`);
  await expect(page.getByRole('main').getByRole('button', { name: REMOVE_ROLE })).toHaveCount(1);
  await fillRoleBlock(await addRoleBlock(page), ROLE_TITLES.buyer, x.venue.name);
  await changeRoles(access, person, [forVenues('chef', y.venue)], [forVenues('manager', x.venue)]);
  await saveButton(page).tap();
  const main = page.getByRole('main');
  await expect(main).toContainText(/исправил кто-то другой/i);
  // How the person is now, in one place: the words of the choices below name every role and every venue.
  await expect(main.locator('p').filter({ hasText: person.name }).filter({ hasText: ROLE_TITLES.chef }).filter({ hasText: y.venue.name })).toBeVisible();
  expect((await rolesInList(access, owner, person))?.map(({ role }) => role)).toEqual(['chef']);
});

test('a role is added and taken while a page is open: the navigation and the buttons follow by themselves', async ({ page, stock, sites }) => {
  const access = new Access(stock.system);
  const { x } = sites;
  const assistant = forVenues('assistant_manager', x.venue);
  const manager = forVenues('manager', x.venue);
  const person = await hireWithRoles(access, [assistant]);
  await openAs(page, person, stock.system.webUrl, 'stock');
  await expectSettled(page);
  const count = page.getByRole('main').getByRole('link', { name: 'Посчитать товар' }).or(page.getByRole('main').getByRole('button', { name: 'Посчитать товар' }));
  await expect(page.getByRole('main').getByRole('link', { name: 'Принять товар' }).first()).toBeVisible();
  await expect(count).toHaveCount(0);
  await changeRoles(access, person, [assistant, manager], [assistant]);
  await comeBack(page);
  await expect(count.first()).toBeVisible();
  await expect.poll(() => navigationNames(page)).toContain('Утро');
  await changeRoles(access, person, [assistant], [assistant, manager]);
  await comeBack(page);
  await expect(count).toHaveCount(0);
  await expect.poll(() => navigationNames(page)).not.toContain('Утро');
});

test('what was typed for a warehouse of a role that is taken stays, and the page says that it is not accepted', async ({ page, stock, sites }) => {
  const access = new Access(stock.system);
  const { x, y } = sites;
  const manager = forVenues('manager', x.venue);
  const buyer = forVenues('buyer', y.venue);
  const person = await hireWithRoles(access, [manager, buyer]);
  await openAs(page, person, stock.system.webUrl, 'stock/receipt');
  const pages = new StockPages(page, stock.system.webUrl);
  await expect(pages.heading('stock/receipt')).toBeVisible();
  await pages.choose(WAREHOUSE, y.warehouse.name);
  await pages.choose(ITEM, y.spare.name);
  await pages.quantity().fill('9,5');
  await pages.price().fill('360');
  const documents = () => access.count('rms.document_versions', `warehouse_id = '${y.warehouse.id}'`);
  const before = documents();
  await changeRoles(access, person, [manager], [manager, buyer]);
  await pages.mainButton.click();
  await pages.expectText(NOT_ACCEPTED);
  await pages.expectText(CLOSED_TO_YOU);
  await expect(pages.quantity()).toHaveValue('9,5');
  await expect(pages.price()).toHaveValue('360');
  expect(documents()).toBe(before);
});
