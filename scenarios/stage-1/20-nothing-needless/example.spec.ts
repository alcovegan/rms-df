import type { Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';

import { Access, personName } from '../../support/access.js';
import { currentPassword, headingOf, phoneField, signInButton } from '../../support/access-pages.js';
import { connectTill } from '../../support/exchange.js';
import { attachOutputOnFailure } from '../../support/fixtures.js';
import { MorningApi } from '../../support/morning-api.js';
import { minutesTo, simpleShop, startOwnSystem, tradeOf, Venue, waitPastMidnight } from '../../support/morning-system.js';
import { addRows } from '../../support/old-database.js';
import { openPage } from '../../support/open-page.js';
import { expectSettled } from '../../support/roles-pages.js';
import { hireWithRoles, rolesInList } from '../../support/several-roles.js';
import { addRoleBlock, navigationNames, roleChoice, saveButton } from '../../support/several-roles-pages.js';
import { expect, test } from '../../support/roles-system.js';
import { leaveSignedOut } from '../../support/sessions.js';
import { ITEM, StockPages, WAREHOUSE } from '../../support/stock-pages.js';
import { ANNA, OLGA, type StockSystem } from '../../support/stock-system.js';
import { START_TIMEOUT_MS } from '../../support/system.js';

/** The example of the ticket, by hand: Анна manages the cafe на Вокзальной and buys for the whole of Лесногорье. */
test.describe.configure({ mode: 'serial', timeout: 240_000 });
const PHONE = { viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true };
test.use(PHONE);

const OWN = { venue: 'Самовар на Вокзальной', warehouse: 'Склад на Вокзальной', sales: '20000' };
const OTHER = { venue: 'Кофе у окна на Лесной', warehouse: 'Склад на Лесной', sales: '14000' };
const money = (roubles: string) => new RegExp(String.raw`(?<!\d)${roubles.slice(0, -3)}\s?${roubles.slice(-3)}(?!\d)`);

let own: StockSystem | undefined;

function running(): StockSystem {
  if (!own) throw new Error('The system has not been started');
  return own;
}

test.beforeAll(async ({ checkout }) => {
  test.setTimeout(START_TIMEOUT_MS + 300_000);
  await waitPastMidnight();
  own = await startOwnSystem(checkout);
  const { system } = own;
  const { exitCode, output } = await system.runCommand('group:create', 'C');
  expect(exitCode, output).toBe(0);
  await connectTill(system.ports, checkout.directory).configure({ licensePlaces: 3 });
  // The helpers of the earlier tickets write in the name of people of group М and hang their dishes on a brand of hers.
  addRows(own.container, 'rms.users', [ANNA, OLGA].map((name, index) => ({ id: randomUUID(), name, position: index === 0 ? 'управляющий' : 'владелец' })));
  addRows(own.container, 'rms.brands', [{ id: randomUUID(), name: 'Лукошко Пицца' }]);
  const trade = tradeOf(own);
  const { day, venues } = await new MorningApi(own.api).morning();
  for (const { venue: name, sales } of [OWN, OTHER]) {
    const found = venues.find((venue) => venue.name === name);
    if (!found) throw new Error(`The group has no ${name}`);
    const venue = new Venue(trade, { existing: found });
    const { shop, dish } = await simpleShop(venue, day, { dishPrice: sales });
    await venue.sell(shop, venue.dayShift(shop, day, [shop.receipt(minutesTo(shop, `${day}T13:00:00`), shop.line(dish, '1'))]));
  }
});
test.afterEach(async ({}, testInfo) => {
  if (own) await attachOutputOnFailure(testInfo, own.system);
});
test.afterAll(() => own?.system.destroy());

async function signIn(page: Page, phone: string, password: string): Promise<void> {
  leaveSignedOut(page.context());
  await openPage(page, running().system.webUrl);
  await phoneField(page).fill(phone);
  await currentPassword(page).fill(password);
  await signInButton(page).click();
}

test('Вера gives Анна two roles, and Анна receives on Лесной, counts only at home and sees no sales of the other cafe', async ({ page, browser }) => {
  const { system } = running();
  const access = new Access(system);
  const anna = await hireWithRoles(access, [], personName('Анна'));
  const owner = await access.owner();

  await signIn(page, '+70000000201', 'rms-training');
  await expect(headingOf(page, /вчера/i)).toBeVisible();
  await openPage(page, `${system.webUrl}employees`);
  const main = page.getByRole('main');
  const row = main.getByRole('listitem').filter({ hasText: anna.name });
  await row.getByRole('link', { name: /исправить/i }).tap();
  const first = await addRoleBlock(page);
  await roleChoice(first).selectOption({ label: 'Управляющий' });
  await first.getByRole('radio', { name: /выбрать/i }).check();
  await first.getByRole('checkbox', { name: OWN.venue }).check();
  const second = await addRoleBlock(page);
  await roleChoice(second).selectOption({ label: 'Закупщик' });
  await second.getByRole('radio', { name: /выбрать/i }).check();
  await second.getByRole('group', { name: 'Лесногорье' }).getByRole('checkbox', { name: /весь город/i }).check();
  await saveButton(page).tap();
  await expect.poll(async () => (await rolesInList(access, owner, anna))?.map(({ role }) => role)).toEqual(['buyer', 'manager']);
  await openPage(page, `${system.webUrl}journal`);
  await expect(main).toContainText(`${anna.name}: роль «Управляющий», ${OWN.venue}`);
  await expect(main).toContainText(`${anna.name}: роль «Закупщик», Лесногорье`);

  const context = await browser.newContext(PHONE);
  const phone = await context.newPage();
  await signIn(phone, anna.phone, anna.password);
  await expect(headingOf(phone, /вчера/i)).toBeVisible();
  await expectSettled(phone);
  expect(await navigationNames(phone)).toEqual(['Утро', 'Склад', 'Рецептуры', 'Журнал', 'Смены']);
  await expect(phone.getByRole('main')).toContainText(money(OWN.sales));
  await expect(phone.getByRole('main')).not.toContainText(OTHER.venue);
  await expect(phone.getByRole('main')).not.toContainText(money(OTHER.sales));

  await openPage(phone, `${system.webUrl}stock/receipt`);
  const pages = new StockPages(phone, system.webUrl);
  await expect(pages.heading('stock/receipt')).toBeVisible();
  await pages.choose(WAREHOUSE, OTHER.warehouse);
  await pages.choose(ITEM, 'Куриное филе');
  await pages.quantity().fill('10');
  await pages.price().fill('360');
  const receipts = () => access.count('rms.document_versions', `warehouse_id = (select id from rms.warehouses where name = '${OTHER.warehouse}')`);
  const before = receipts();
  await pages.mainButton.click();
  await expect.poll(receipts).toBe(before + 1);

  // One warehouse to count in: nothing is asked, and the other one is not there.
  await openPage(phone, `${system.webUrl}stock/count`);
  await expectSettled(phone);
  await expect(phone.getByRole('main')).not.toContainText(OTHER.warehouse);
  await openPage(phone, `${system.webUrl}shifts`);
  await expectSettled(phone);
  await expect(phone.getByRole('main')).not.toContainText(OTHER.venue);
  await expect(phone.getByRole('main')).not.toContainText(money(OTHER.sales));
  await context.close();

  const egor = await browser.newContext(PHONE);
  const yegor = await egor.newPage();
  await signIn(yegor, '+70000000204', 'rms-training');
  await expect(headingOf(yegor, 'Склад')).toBeVisible();
  await expectSettled(yegor);
  await expect(yegor.getByRole('main').getByRole('link', { name: 'Принять товар' }).first()).toBeVisible();
  await expect(yegor.getByRole('main').getByRole('link', { name: 'Посчитать товар' }).or(yegor.getByRole('main').getByRole('button', { name: 'Посчитать товар' }))).toHaveCount(0);
  await egor.close();
});
