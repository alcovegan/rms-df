import { Access } from '../../support/access.js';
import { currentPassword, openSignedOut, phoneField, signInButton } from '../../support/access-pages.js';
import { changeRole, forCities, forGroup, forVenues, hireWithRole, reachesInTable, type RoleName, ROLE_TITLES } from '../../support/roles.js';
import { ASK_OWNER, CHECK_AGAIN, CLOSED, CLOSED_TO_YOU, expectSettled, heading, NO_ROLE_ADVICE, NO_ROLE_YET, NOT_ACCEPTED, NOT_KNOWN_EARLIER, openAs, watchData } from '../../support/roles-pages.js';
import { expect, test } from '../../support/roles-system.js';
import { openPage } from '../../support/open-page.js';
import { ITEM, StockPages, WAREHOUSE } from '../../support/stock-pages.js';

/** What a person with a role finds on the pages, on a phone. */
test.describe.configure({ mode: 'default', timeout: 180_000 });
test.use({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true });

const ADDRESSES = ['', 'stock', 'recipes', 'journal', 'shifts', 'structure', 'employees', 'purchases', 'stock/receipt', 'purchases/order', 'me'];

test('without a role every address shows «Вы» without the navigation, and «Проверить ещё раз» opens the pages once it is given', async ({ page, stock, world }) => {
  const access = new Access(stock.system);
  const person = await hireWithRole(access, null);
  const data = watchData(page);
  for (const address of ADDRESSES) {
    await openAs(page, person, stock.system.webUrl, address);
    await expect(heading(page, 'Вы'), address).toBeVisible();
    await expect(page.getByRole('main'), address).toContainText(NO_ROLE_YET);
    await expect(page.getByRole('main'), address).toContainText(NO_ROLE_ADVICE);
    await expect(page.getByRole('navigation'), address).toHaveCount(0);
  }
  expect(data.asked).toEqual([]);
  await changeRole(access, person, forVenues('manager', world.a1.venue), null);
  await page.getByRole('button', { name: CHECK_AGAIN }).click();
  await expect(page.getByRole('navigation').first()).toBeVisible();
  await expect(page.getByRole('main')).not.toContainText(NO_ROLE_YET);
});

test('the first page is the first open one: «Закупки» with a way to «Приёмка» for a buyer, «Склад» for an assistant', async ({ page, stock, world }) => {
  const access = new Access(stock.system);
  const assistant = await hireWithRole(access, forVenues('assistant_manager', world.a1.venue));
  const signIn = async (phone: string, password: string) => {
    await page.context().clearCookies();
    await openSignedOut(page, stock.system.webUrl);
    await phoneField(page).fill(phone);
    await currentPassword(page).fill(password);
    await signInButton(page).click();
  };
  for (const [person, address, title] of [[world.buyer, 'purchases', 'Закупки'], [assistant, 'stock', 'Склад'], [world.manager, '', /вчера/i]] as const) {
    await signIn(person.phone, person.password);
    await expect(heading(page, title), person.name).toBeVisible();
    await expect(page, person.name).toHaveURL(`${stock.system.webUrl}${address}`);
  }
  // Opening «/» with a session does the same, and a press on «Утро» says that it is closed.
  await openAs(page, assistant, stock.system.webUrl);
  await expect(page).toHaveURL(`${stock.system.webUrl}stock`);
  await page.getByRole('banner').getByRole('link', { name: 'Утро', exact: true }).click();
  await expect(heading(page, CLOSED)).toBeVisible();
  await openAs(page, world.buyer, stock.system.webUrl);
  await expect(heading(page, 'Закупки')).toBeVisible();
  await page.getByRole('main').getByRole('link', { name: /при[её]мк|принять/i }).first().click();
  await expect(heading(page, 'Приёмка')).toBeVisible();
});

type Section = Parameters<typeof reachesInTable>[1];
type Level = Parameters<typeof reachesInTable>[2];
/** An address is open if one of these is reached. */
const OPENED_BY: Readonly<Record<string, readonly (readonly [Section, Level])[]>> = {
  '': [['cost', 'sees']],
  stock: [['stock', 'sees']],
  recipes: [['recipes', 'sees']],
  journal: [['stock', 'sees']],
  shifts: [['sales_and_shifts', 'sees']],
  structure: [['group_structure', 'sees']],
  employees: [['employees_and_roles', 'sees']],
  purchases: [['purchase_orders', 'sees'], ['goods_receipts', 'sees'], ['suppliers', 'sees']],
  'stock/receipt': [['goods_receipts', 'decides']],
  'stock/opening': [['stock', 'decides']],
  'stock/cooking': [['stock', 'decides']],
  'stock/count': [['stock', 'decides']],
  'purchases/order': [['purchase_orders', 'decides_within']],
  'purchases/price': [['suppliers', 'decides']],
  'recipes/new': [['recipes', 'decides']],
};
const OF_ROLES: readonly RoleName[] = ['brand_manager', 'chef', 'purchasing_manager', 'buyer', 'manager', 'assistant_manager', 'accountant'];

test('a closed page of each of the seven roles says so, asks nothing and leads to an open one; the others open', async ({ page, stock }) => {
  test.setTimeout(600_000);
  const access = new Access(stock.system);
  const data = watchData(page);
  for (const role of OF_ROLES) {
    const person = await hireWithRole(access, forGroup(role));
    for (const [address, needs] of Object.entries(OPENED_BY)) {
      // «/» that is closed goes on to the first open page, which has a scenario of its own.
      if (address === '' && !reachesInTable(role, 'cost', 'sees')) continue;
      data.asked.length = 0;
      data.refused.length = 0;
      await openAs(page, person, stock.system.webUrl, address);
      await expectSettled(page);
      const what = `${ROLE_TITLES[role]}: ${address}`;
      if (needs.some(([section, level]) => reachesInTable(role, section, level))) {
        await expect.soft(heading(page, CLOSED), what).toHaveCount(0);
        await expect.soft(page.getByRole('main'), what).not.toContainText(/не удалось/i);
        expect.soft(data.refused, what).toEqual([]);
      } else {
        await expect.soft(heading(page, CLOSED), what).toBeVisible();
        await expect.soft(page.getByRole('main'), what).toContainText(ASK_OWNER);
        await expect.soft(page.getByRole('main').getByRole('link').first(), what).toBeVisible();
        expect.soft(data.asked, `${what} asks nothing`).toEqual([]);
      }
    }
  }
});

test('pages that are open in part leave the rest out, without an error and without asking for it', async ({ page, stock, world }) => {
  const access = new Access(stock.system);
  const { a1 } = world;
  const brand = await hireWithRole(access, forCities('brand_manager', a1.city));
  const assistant = await hireWithRole(access, forVenues('assistant_manager', a1.venue));
  const data = watchData(page);
  const visits = [
    [brand, ['', 'shifts', `shifts/${a1.shiftId}`]],
    [world.buyer, ['purchases', 'stock/receipt']],
    [assistant, ['stock', 'shifts', `shifts/${a1.shiftId}`]],
  ] as const;
  for (const [person, addresses] of visits) {
    for (const address of addresses) {
      data.asked.length = 0;
      data.refused.length = 0;
      await openAs(page, person, stock.system.webUrl, address);
      await expectSettled(page);
      const what = `${person.name}: ${address}`;
      await expect.soft(heading(page, CLOSED), what).toHaveCount(0);
      await expect.soft(page.getByRole('main'), what).not.toContainText(/не удалось/i);
      expect.soft(data.refused, what).toEqual([]);
      if (person === brand) await expect.soft(page.getByRole('button', { name: 'Посмотрел' }), what).toHaveCount(0);
      if (person === world.buyer) expect.soft(data.asked.filter((path) => path.startsWith('/api/purchase-orders')), what).toEqual([]);
      if (person === assistant && address.startsWith('shifts')) await expect.soft(page.getByRole('main'), what).not.toContainText(/себестоимость|фудкост/i);
    }
  }
});

test('to the manager of one venue no page tells a name of another, and the morning speaks of the own venues', async ({ page, stock, world }) => {
  const { a1, a2, b1, central, manager, chef } = world;
  const foreign = [a2.venue.name, a2.warehouse.name, a2.office.name, b1.venue.name, b1.warehouse.name, b1.office.name, b1.city.name, b1.brand.name, central.name, world.stranger.name];
  const addresses = ['', 'stock', 'journal', 'shifts', 'purchases', 'purchases/order', 'stock/receipt', 'employees', 'me', 'recipes', 'shortages', 'price-rises'];
  for (const address of addresses) {
    await openAs(page, manager, stock.system.webUrl, address);
    await expectSettled(page);
    const content = await page.content();
    for (const name of foreign) expect.soft(content.includes(name), `${address} tells ${name}`).toBe(false);
  }
  await openAs(page, manager, stock.system.webUrl);
  await expect(page.getByRole('main')).toContainText(a1.venue.name);
  await expect(page.getByRole('main')).not.toContainText(/вся группа/i);
  await expect(page.getByRole('button', { name: /по брендам/i }).or(page.getByRole('radio', { name: /по брендам/i }))).toHaveCount(0);
  await openAs(page, chef, stock.system.webUrl);
  await expect(page.getByRole('main')).toContainText(a2.venue.name);
  await expect(page.getByRole('main')).not.toContainText(/вся группа/i);
  await openAs(page, chef, stock.system.webUrl, `cities/${a1.city.id}`);
  await expect(page.getByRole('main').getByRole('link', { name: 'Ваши заведения' })).toBeVisible();
  await expect(page.getByRole('main')).not.toContainText(/вся группа/i);
});

test('an order form is open to the manager, with the warehouses of the own venue alone', async ({ page, stock, world }) => {
  await openAs(page, world.manager, stock.system.webUrl, 'purchases/order');
  await expect(heading(page, 'Новый заказ')).toBeVisible();
  await expect.poll(() => page.content()).toContain(world.a1.warehouse.name);
  expect(await page.content()).not.toContain(world.a2.warehouse.name);
});

test('another place while the page is open: after coming back to it nothing of the former one stays', async ({ page, stock, world }) => {
  const access = new Access(stock.system);
  const { a1, b1 } = world;
  const first = forVenues('manager', a1.venue);
  const person = await hireWithRole(access, first);
  await openAs(page, person, stock.system.webUrl);
  await expect(page.getByRole('main')).toContainText(a1.venue.name);
  await changeRole(access, person, forVenues('manager', b1.venue), first);
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(page.getByRole('main')).toContainText(b1.venue.name);
  await expect(page.locator('body')).not.toContainText(a1.venue.name);
});

test('what was typed into a form stays when the place is taken, and the page says why it is not accepted', async ({ page, pageLine, stock, world }) => {
  const access = new Access(stock.system);
  const { a1, a2 } = world;
  const first = forVenues('manager', a1.venue);
  const person = await hireWithRole(access, first);
  await openAs(page, person, stock.system.webUrl, 'stock/receipt');
  const pages = new StockPages(page, stock.system.webUrl);
  await expect(pages.heading('stock/receipt')).toBeVisible();
  await pages.choose(WAREHOUSE, a1.warehouse.name);
  await pages.choose(ITEM, a1.item.name);
  await pages.quantity().fill('9,5');
  await pages.price().fill('360');
  const documents = () => access.count('rms.document_versions', `warehouse_id = '${a1.warehouse.id}'`);
  const before = documents();
  // The first sending gets no answer, so nobody can know what has become of it.
  pageLine.breakFor('documents', 'server silent');
  await pages.mainButton.click();
  await pages.expectText(/повтор/i, 20_000);
  pageLine.repair();
  await changeRole(access, person, forVenues('manager', a2.venue), first);
  await pages.mainButton.click();
  await pages.expectText(NOT_ACCEPTED);
  await pages.expectText(CLOSED_TO_YOU);
  await pages.expectText(NOT_KNOWN_EARLIER);
  await expect(pages.quantity()).toHaveValue('9,5');
  await expect(pages.price()).toHaveValue('360');
  expect(documents()).toBe(before);
  await openPage(page, `${stock.system.webUrl}stock/receipt`);
  await expect(pages.quantity()).toHaveValue('9,5');
});

test('a manager reads «Сотрудники», but only an owner can add, correct or invite somebody there', async ({ page, stock, world }) => {
  const access = new Access(stock.system);
  const colleague = await hireWithRole(access, forVenues('assistant_manager', world.a1.venue));
  const actions = /добавить сотрудника|исправить|дать ссылку|новая ссылка/i;
  await openAs(page, world.manager, stock.system.webUrl, 'employees');
  await expect(heading(page, 'Сотрудники')).toBeVisible();
  const main = page.getByRole('main');
  await expect(main).toContainText(colleague.name);
  await main.getByText(colleague.name).click();
  await expect(main.getByRole('button', { name: actions }).or(main.getByRole('link', { name: actions }))).toHaveCount(0);
});
