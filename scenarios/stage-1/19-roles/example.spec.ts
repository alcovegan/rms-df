import type { Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';

import { Access, personName } from '../../support/access.js';
import { currentPassword, headingOf, phoneField, signInButton } from '../../support/access-pages.js';
import { connectTill } from '../../support/exchange.js';
import { attachOutputOnFailure } from '../../support/fixtures.js';
import { minutesTo, simpleShop, startOwnSystem, tradeOf, Venue, waitPastMidnight } from '../../support/morning-system.js';
import { addRows } from '../../support/old-database.js';
import { MorningApi } from '../../support/morning-api.js';
import { openPage } from '../../support/open-page.js';
import { hireWithRole } from '../../support/roles.js';
import { expectSettled } from '../../support/roles-pages.js';
import { expect, test } from '../../support/roles-system.js';
import { leaveSignedOut } from '../../support/sessions.js';
import { ANNA, OLGA, type StockSystem } from '../../support/stock-system.js';
import { START_TIMEOUT_MS } from '../../support/system.js';

/** The example of the ticket, by hand: six cafes, 90 000 ₽ yesterday, 15 000 of them in the one on Заречная. */
test.describe.configure({ mode: 'serial', timeout: 180_000 });
const PHONE = { viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true };
test.use(PHONE);

const RIVER = 'Самовар на Заречной';
/** What yesterday has brought, by the names of the group С. */
const SALES: Readonly<Record<string, string>> = {
  'Самовар на Вокзальной': '20000',
  'Самовар на Набережной': '18000',
  [RIVER]: '15000',
  'Кофе у окна на Лесной': '14000',
  'Пироги на Рыночной': '13000',
  'Кофе у окна на Озёрной': '10000',
};
const money = (roubles: number) => new RegExp(String.raw`(?<!\d)${Math.floor(roubles / 1000)}\s?000(?!\d)`);

let own: StockSystem | undefined;
let foreignShift = '';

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
  for (const [name, sum] of Object.entries(SALES)) {
    const found = venues.find((venue) => venue.name === name);
    if (!found) throw new Error(`The group has no ${name}`);
    const venue = new Venue(trade, { existing: found });
    const { shop, dish } = await simpleShop(venue, day, { dishPrice: sum });
    const [shift] = await venue.sell(shop, venue.dayShift(shop, day, [shop.receipt(minutesTo(shop, `${day}T13:00:00`), shop.line(dish, '1'))]));
    if (name === 'Самовар на Вокзальной') foreignShift = shift?.id ?? '';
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

test('Вера gives Дарья the role of the manager of the cafe on Заречная, and Дарья sees 15 000 ₽ and that cafe alone', async ({ page, browser }) => {
  const { system } = running();
  const access = new Access(system);
  const darya = await hireWithRole(access, null, personName('Дарья'));
  const veraName = (await access.users()).find(({ isOwner, position }) => isOwner === true && position === 'владелец')?.['name'];
  expect(veraName).toBeDefined();

  const vera = page;
  await signIn(vera, '+70000000201', 'rms-training');
  await expect(headingOf(vera, /вчера/i)).toBeVisible();
  await expect(vera.getByRole('main')).toContainText(money(90_000));
  for (const name of Object.keys(SALES)) await expect(vera.getByRole('main')).toContainText(name);

  await openPage(vera, `${system.webUrl}employees`);
  const row = vera.getByRole('main').getByRole('listitem').filter({ hasText: darya.name });
  await expect(row).toContainText('Роли нет');
  await row.getByRole('link', { name: /исправить/i }).or(row.getByRole('button', { name: /исправить/i })).first().tap();
  const main = vera.getByRole('main');
  await expect(main).toContainText('Увидит только свою страницу.');
  // Since ticket 20 a role is a block of its own, which has to be added first.
  const addRole = main.getByRole('button', { name: 'Добавить роль' });
  const roleField = main.getByRole('combobox', { name: /роль/i });
  await expect(roleField.or(addRole).first()).toBeVisible();
  if ((await roleField.count()) === 0) await addRole.tap();
  await roleField.selectOption({ label: 'Управляющий' });
  await main.getByRole('radio', { name: /выбрать/i }).check();
  await main.getByRole('button', { name: /сохранить|записать|исправить/i }).tap();
  await expect(main).toContainText('Выберите хотя бы одно место');
  await main.getByRole('checkbox', { name: RIVER }).check();
  await main.getByRole('button', { name: /сохранить|записать|исправить/i }).tap();
  await expect.poll(() => access.count('rms.user_roles', `user_id = '${darya.id}' and role = 'manager' and not whole_group`)).toBe(1);
  await openPage(vera, `${system.webUrl}employees`);
  await expect(row).toContainText('Управляющий');
  await expect(row).toContainText(RIVER);
  await openPage(vera, `${system.webUrl}journal`);
  await expect(vera.getByRole('main')).toContainText(`${darya.name}: роль «Управляющий», ${RIVER}`);

  const context = await browser.newContext(PHONE);
  const phone = await context.newPage();
  await signIn(phone, darya.phone, darya.password);
  await expect(headingOf(phone, /вчера/i)).toBeVisible();
  await expect(phone.getByRole('main')).toContainText(money(15_000));
  await expect(phone.getByRole('main')).toContainText(RIVER);
  const others = Object.keys(SALES).filter((name) => name !== RIVER);
  for (const address of ['', 'stock', 'journal', 'shifts', 'employees', 'purchases', 'me']) {
    await openPage(phone, `${system.webUrl}${address}`);
    await expectSettled(phone);
    const content = await phone.content();
    for (const name of others) expect.soft(content.includes(name), `${address} tells ${name}`).toBe(false);
    await expect.soft(phone.locator('body'), address).not.toContainText(money(90_000));
  }
  await openPage(phone, `${system.webUrl}shifts/${foreignShift}`);
  await expect(phone.getByRole('main')).toContainText('Смена не найдена');
  await context.close();
});
