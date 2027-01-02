import { Access } from '../../support/access.js';
import { openPage } from '../../support/open-page.js';
import { EVERY_ROLE, forGroup, forVenues, type RoleBody, type RoleName, ROLE_TITLES } from '../../support/roles.js';
import { expectSettled, openAs } from '../../support/roles-pages.js';
import { hireWithRoles, highestOf, reaches } from '../../support/several-roles.js';
import { expectedNavigation, navigationNames, walkEverywhere } from '../../support/several-roles-pages.js';
import { expect, test } from '../../support/several-roles-system.js';
import type { Sites } from '../../support/several-roles-world.js';

/**
 * S48: whatever the role, the navigation has exactly the open sections, and every link of every open page leads to an open
 * page. The links are collected by walking, so one that is added later is tried too.
 */
test.describe.configure({ mode: 'default', timeout: 900_000 });
test.use({ viewport: { width: 1024, height: 800 } });

interface Walker {
  readonly title: string;
  readonly roles: (sites: Sites) => readonly RoleBody[];
}

const ONE_ROLE: readonly Walker[] = EVERY_ROLE.filter((role) => role !== 'owner').map((role) => ({
  title: `«${ROLE_TITLES[role]}»`,
  // Two venues: one has a plan of food cost, the other has none, and both have an empty warehouse.
  roles: ({ x, y }) => [forVenues(role, x.venue, y.venue)],
}));

const TWO_ROLES: readonly Walker[] = [
  { title: '«Управляющий» here and «Закупщик» there', roles: ({ x, z }) => [forVenues('manager', x.venue), forVenues('buyer', z.venue)] },
  { title: '«Управляющий» here and «Бухгалтер» there', roles: ({ x, y }) => [forVenues('manager', x.venue), forVenues('accountant', y.venue)] },
  { title: '«Бренд-менеджер» of the group and «Помощник управляющего»', roles: ({ x }) => [forGroup('brand_manager'), forVenues('assistant_manager', x.venue)] },
];

for (const { title, roles } of [...ONE_ROLE, ...TWO_ROLES]) {
  test(`${title}: the navigation of the table, and no way from any page to a closed one, and no advice to go there`, async ({ page, stock, sites }) => {
    const access = new Access(stock.system);
    const given = roles(sites);
    const names = given.map(({ role }) => role as RoleName);
    const person = await hireWithRoles(access, given);
    await openAs(page, person, stock.system.webUrl, 'me');
    await expectSettled(page);
    const navigation = expectedNavigation(names);
    expect(await navigationNames(page)).toEqual(navigation);

    const levels = highestOf(names);
    // The empty warehouse, where a page has the most to advise.
    const also = reaches(levels['stock'], 'sees') ? [`/stock?warehouse=${sites.x.office.id}`, `/stock?warehouse=${sites.y.office.id}`] : [];
    const { visited } = await walkEverywhere(page, stock.system.webUrl, person, { roles: given, ownerToken: await access.owner(), also });
    // The walk has got somewhere: every item of the navigation has been opened.
    const addressOf: Readonly<Record<string, string>> = { Склад: '/stock', Закупки: '/purchases', Рецептуры: '/recipes', Журнал: '/journal', Смены: '/shifts' };
    for (const item of navigation) {
      const address = addressOf[item];
      if (address !== undefined) expect.soft(visited, item).toContain(address);
    }
    await test.info().attach('visited', { body: visited.join('\n'), contentType: 'text/plain' });
  });
}

test('the owner is advised on the same pages what the others may not be, and has every item of the navigation', async ({ page, stock, sites }) => {
  const access = new Access(stock.system);
  await openAs(page, { token: await access.owner() }, stock.system.webUrl);
  await expectSettled(page);
  expect(await navigationNames(page)).toEqual(['Утро', 'Склад', 'Рецептуры', 'Журнал', 'Смены', 'Состояние системы']);
  // Some venues have a plan, so the whole group is not asked for one: the row of the venue without it is, and its day.
  const { y, day } = sites;
  await expect(page.getByRole('main').locator(`a[href="/venues/${y.venue.id}/plan"]`)).toHaveText('Задать план фудкоста');
  await openPage(page, `${stock.system.webUrl}venues/${y.venue.id}/${day}`);
  await expectSettled(page);
  await expect(page.getByRole('main')).toContainText('Задайте план фудкоста');
  await openPage(page, `${stock.system.webUrl}stock?warehouse=${sites.x.office.id}`);
  await expectSettled(page);
  await expect(page.getByRole('main')).toContainText(/введите начальный остаток/i);
});
