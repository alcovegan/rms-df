import type { Browser, Page } from '@playwright/test';

import { Access, linkIn, newPhone, PASSWORD, personName } from '../../support/access.js';
import { currentPassword, expectMorning, headingOf, newPassword, openSignedOut, SIGN_IN_HEADING, signInOnPage, textWithFields } from '../../support/access-pages.js';
import { expect, test } from '../../support/access-system.js';
import { query } from '../../support/database.js';
import { openPage } from '../../support/open-page.js';
import { leaveSignedOut } from '../../support/sessions.js';
import { StockPages, WAREHOUSE } from '../../support/stock-pages.js';
import { CHICKEN } from '../../support/stock-system.js';

/** The example of the ticket, by hand, on two phones: the owner's and Anna's. */
test.describe.configure({ mode: 'default', timeout: 180_000 });
const PHONE = { viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true };
test.use(PHONE);

async function annasPhone(browser: Browser): Promise<Page> {
  const context = await browser.newContext(PHONE);
  leaveSignedOut(context);
  return context.newPage();
}

test('Vera hires Anna by a link, Anna records a receipt under her name, and a new link ends her old sign-in', async ({ page, browser, stock }) => {
  const access = new Access(stock.system);
  const vera = await access.hire({ name: personName('Вера') });
  await access.makeOwner(vera.id);
  const [name, phone, warehouse] = [personName('Анна'), newPhone(), stock.newWarehouse()];
  await openSignedOut(page, `${stock.system.webUrl}employees`);
  await signInOnPage(page, vera);
  const main = page.getByRole('main');
  const action = (words: RegExp) => main.getByRole('button', { name: words }).or(main.getByRole('link', { name: words })).first();
  const readLink = () => textWithFields(page);
  const invitationLink = async () => {
    await expect.poll(readLink).toMatch(/\/invite#[A-Za-z0-9_-]{43}/);
    return linkIn(await readLink());
  };

  await action(/добавить сотрудника/i).tap();
  await main.getByRole('textbox', { name: /имя/i }).fill(name);
  await main.getByRole('textbox', { name: /должность/i }).fill('управляющий');
  await main.getByRole('textbox', { name: /телефон|номер/i }).fill(phone);
  await main.getByRole('button', { name: /добавить(?! роль)|пригласить|сохранить|записать/i }).tap();
  const first = await invitationLink();
  // Ticket 19: without a role a person sees only «Вы», and this one is going to work.
  await access.makeOwner(query(access.container, `select user_id from rms.user_access where phone = '${phone}'`));

  const anna = await annasPhone(browser);
  await openPage(anna, `${first.address}/invite#${first.token}`);
  await expect(headingOf(anna, /придумайте пароль/)).toBeVisible();
  await newPassword(anna).fill(PASSWORD);
  await anna.getByRole('button', { name: 'Сохранить и войти' }).tap();
  await expectMorning(anna);

  const evening = new StockPages(anna, stock.system.webUrl);
  await evening.open('stock/receipt');
  await expect(evening.main.getByRole('combobox', { name: /кто|сотрудник/i })).toHaveCount(0);
  await evening.expectNoText(/(?<![а-яё])кто(?![а-яё])/i);
  await evening.choose(WAREHOUSE, warehouse.name);
  await evening.fillLine({ item: CHICKEN, quantity: '9,5', price: '360' });
  await evening.mainButton.tap();
  await expect.poll(() => stock.onlyRow(warehouse)).toMatchObject({ quantity: '9.5' });
  await evening.open('journal');
  await evening.waitForBlock([new RegExp(name), new RegExp(warehouse.name)]);

  await openPage(page, `${stock.system.webUrl}employees`);
  // Others in the list may be called Anna as well.
  await main.getByRole('listitem').filter({ hasText: name }).getByRole('button', { name: /новая ссылка/i }).tap();
  const second = await invitationLink();
  const newDevice = await annasPhone(browser);
  await openPage(newDevice, `${second.address}/invite#${second.token}`);
  await newPassword(newDevice).fill('другой пароль 2027');
  await newDevice.getByRole('button', { name: 'Сохранить и войти' }).tap();
  await expectMorning(newDevice);

  await openPage(anna, `${stock.system.webUrl}stock`);
  await expect(headingOf(anna, SIGN_IN_HEADING), 'the old phone is signed out').toBeVisible();
  await expect(currentPassword(anna)).toBeVisible();
  await anna.context().close();
  await newDevice.context().close();
});
