import type { Browser, Page } from '@playwright/test';

import { Access, linkIn, newPhone, PASSWORD, personName, shownPhone, type SignedPerson } from '../../support/access.js';
import { currentPassword, expectMorning, FORGOTTEN, headingOf, LINK_OVER, newPassword, openSignedOut, ownMark, phoneField, SIGN_IN_HEADING, signInButton, signInOnPage, signOutOnPage, textWithFields, TOO_MANY, WRONG } from '../../support/access-pages.js';
import { openPage } from '../../support/open-page.js';
import { leaveSignedOut, sessionCookie } from '../../support/sessions.js';
import { expect, test } from '../../support/access-system.js';
import type { StockSystem } from '../../support/stock-system.js';

/** «Вход», the link of an invitation, «Вы» and «Сотрудники», on a phone. */
test.describe.configure({ mode: 'default', timeout: 90_000 });
test.use({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true });

const ADDRESSES = ['', 'stock', 'journal', 'employees', 'me', 'stock/receipt', 'recipes', 'structure', 'shifts', 'system'];
const WANTED = { journal: 'Журнал', 'stock/receipt': 'Приёмка' };
const SHOW = /показать|увидеть/i;

/** Another phone: nobody is signed in there. */
async function otherPhone(browser: Browser): Promise<Page> {
  const context = await browser.newContext({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true });
  leaveSignedOut(context);
  return context.newPage();
}

async function signedIn(page: Page, stock: StockSystem, person: SignedPerson, address = ''): Promise<void> {
  await openSignedOut(page, `${stock.system.webUrl}${address}`);
  await signInOnPage(page, person);
  await expect(ownMark(page)).toBeVisible();
}

test('without signing in every address shows «Вход» and nothing else, and after it the wanted page is there', async ({ page, stock }) => {
  const person = await new Access(stock.system).hire();
  const given: string[] = [];
  page.on('response', (response) => {
    const { pathname } = new URL(response.url());
    if (pathname.startsWith('/api/') && response.ok() && !/^\/api\/(system|session)/.test(pathname)) given.push(pathname);
  });
  for (const address of ADDRESSES) {
    await openSignedOut(page, `${stock.system.webUrl}${address}`);
    await expect(headingOf(page, SIGN_IN_HEADING), address).toBeVisible();
    await expect(page).toHaveURL(`${stock.system.webUrl}${address}`);
    await expect(page.getByRole('navigation'), 'no navigation before').toHaveCount(0);
    await expect(ownMark(page)).toHaveCount(0);
    await expect(page.getByText(FORGOTTEN)).toBeVisible();
  }
  expect(given).toEqual([]);
  for (const [address, heading] of Object.entries(WANTED)) {
    await page.context().clearCookies();
    await openPage(page, `${stock.system.webUrl}${address}`);
    await signInOnPage(page, person);
    await expect(headingOf(page, heading)).toBeVisible();
    await expect(page).toHaveURL(`${stock.system.webUrl}${address}`);
  }
});

test('the fields are those that password managers know, the password can be shown, and a wrong one keeps the number', async ({ page, stock }) => {
  const person = await new Access(stock.system).hire();
  await openSignedOut(page, stock.system.webUrl);
  await expect(phoneField(page)).toHaveAttribute('autocomplete', 'username');
  await expect(currentPassword(page)).toHaveAttribute('type', 'password');
  await signInOnPage(page, { phone: person.phone, password: 'не тот пароль' });
  await expect(page.getByText(WRONG)).toBeVisible();
  await expect(phoneField(page)).toHaveValue(person.phone);
  await currentPassword(page).fill('виден');
  await page.getByRole('button', { name: SHOW }).click();
  await expect(currentPassword(page)).toHaveAttribute('type', 'text');
  await expect(currentPassword(page)).toHaveValue('виден');
  await currentPassword(page).fill(person.password);
  await signInButton(page).click();
  await expectMorning(page);
});

test('after too many attempts the page says to wait, and the button works again by itself', async ({ page, stock }) => {
  const access = new Access(stock.system);
  const person = await access.hire();
  for (let attempt = 0; attempt < 5; attempt += 1) await access.signIn(person.phone, 'мимо мимо');
  await page.clock.install();
  await openSignedOut(page, stock.system.webUrl);
  await signInOnPage(page, person);
  await expect(page.getByText(TOO_MANY)).toBeVisible();
  await expect(signInButton(page)).toBeDisabled();
  access.ageFailures(person.phone, '2 minutes');
  await page.clock.fastForward('01:05');
  await expect(signInButton(page)).toBeEnabled();
  await signInButton(page).click();
  await expectMorning(page);
});

test('«Вход» itself says that the server or the database is away, and what was typed stays', async ({ page, pageLine, stock }) => {
  await openSignedOut(page, stock.system.webUrl);
  await phoneField(page).fill('+7 900 000-00-00');
  await currentPassword(page).fill('какой-то пароль');
  pageLine.breakFor('documents', 'database down');
  await signInButton(page).click();
  await expect(page.getByText(/база данных недоступна/i)).toBeVisible();
  pageLine.breakFor('documents', 'server silent');
  await signInButton(page).click();
  await expect(page.getByText(/сервер не отвечает/i)).toBeVisible();
  await expect(phoneField(page)).toHaveValue('+7 900 000-00-00');
  await expect(currentPassword(page)).toHaveValue('какой-то пароль');
});

test('the round mark leads to «Вы» with name, position and number, and «Выйти» ends the session at once', async ({ page, stock }) => {
  const access = new Access(stock.system);
  const person = await access.hire({ name: 'Ульяна Ёлкина', position: 'пекарь' });
  await signedIn(page, stock, person);
  await expect(ownMark(page)).toHaveText(/^\s*УЁ\s*$/);
  const { width = 0, height = 0 } = (await ownMark(page).boundingBox()) ?? {};
  expect(Math.min(width, height)).toBeGreaterThanOrEqual(44);
  await ownMark(page).click();
  await expect(headingOf(page, 'Вы')).toBeVisible();
  for (const shown of [person.name, person.position, shownPhone(person.phone)]) await expect(page.getByRole('main')).toContainText(shown);
  await expect(page.getByRole('main').getByRole('link', { name: 'Сотрудники' })).toBeVisible();
  const before = access.sessionsOf(person);
  await signOutOnPage(page);
  expect(access.sessionsOf(person)).toBe(before - 1);
  await page.goBack();
  await expect(headingOf(page, SIGN_IN_HEADING)).toBeVisible();
  await expect(page.getByText(person.name)).toHaveCount(0);
});

test('the link: the name, the number, one password, then «Утро»; the token leaves the address, and the link is over', async ({ page, stock, browser }) => {
  const access = new Access(stock.system);
  const person = await access.addUser({ name: 'Анна Ссылкина' });
  const { token } = await access.invite(person.id);
  const sent: string[] = [];
  page.on('request', (request) => sent.push(request.url()));
  await openSignedOut(page, `${stock.system.webUrl}invite#${token}`);
  await expect(headingOf(page, `${person.name}, придумайте пароль`)).toBeVisible();
  await expect(page.getByText(shownPhone(person.phone))).toBeVisible();
  await expect(page.getByText(/не короче 8 знаков/i)).toBeVisible();
  await expect(page.locator('input[type="password"]')).toHaveCount(1);
  await page.getByRole('button', { name: SHOW }).click();
  await expect(newPassword(page)).toHaveAttribute('type', 'text');
  await newPassword(page).fill('коротко');
  await page.getByRole('button', { name: 'Сохранить и войти' }).click();
  await expect(headingOf(page, /придумайте пароль/)).toBeVisible();
  await newPassword(page).fill(PASSWORD);
  await page.getByRole('button', { name: 'Сохранить и войти' }).click();
  await expectMorning(page);
  await expect(page).toHaveURL(stock.system.webUrl);
  expect(sent.filter((url) => url.includes(token)), 'in no address that a server or a log sees').toEqual([]);
  expect(await page.evaluate(() => JSON.stringify([location.href, history.state, sessionStorage, localStorage]))).not.toContain(token);

  const other = await otherPhone(browser);
  await openPage(other, `${stock.system.webUrl}invite#${token}`);
  await expect(other.getByText(LINK_OVER)).toBeVisible();
  await expect(other.getByText(/попросите новую у владельца/i)).toBeVisible();
  await other.getByRole('link', { name: SIGN_IN_HEADING }).click();
  await expect(headingOf(other, SIGN_IN_HEADING)).toBeVisible();
  await other.context().close();
});

test('opened where somebody else is signed in, the link says who will be signed out, and then that one is', async ({ page, stock }) => {
  const access = new Access(stock.system);
  const boris = await access.hire({ name: personName('Борис') });
  const anna = await access.addUser({ name: personName('Анна') });
  await signedIn(page, stock, boris);
  const { token } = await access.invite(anna.id);
  // One from choosing the password, as if on another device, and the one of this browser.
  const ofBrowser = (await sessionCookie(page.context())) ?? '';
  expect((await access.session(ofBrowser)).status).toBe(200);
  await openPage(page, `${stock.system.webUrl}invite#${token}`);
  await expect(page.getByRole('main').or(page.locator('body')).first()).toContainText(boris.name);
  await expect(page.getByText(/выйд|вышл|выход|выйти|вход закончится/i).first()).toBeVisible();
  await newPassword(page).fill(PASSWORD);
  await page.getByRole('button', { name: 'Сохранить и войти' }).click();
  await expectMorning(page);
  await ownMark(page).click();
  await expect(page.getByRole('main')).toContainText(anna.name);
  expect((await access.session(ofBrowser)).status, 'the session of this browser is replaced').toBe(401);
  expect((await access.session(boris.token)).status, 'the other device of Boris stays signed in').toBe(200);
});

test('when the answer to «Сохранить и войти» is lost, the password works, and the page does not pretend that nothing happened', async ({ page, pageLine, stock }) => {
  const access = new Access(stock.system);
  const person = await access.addUser();
  const { token } = await access.invite(person.id);
  await openSignedOut(page, `${stock.system.webUrl}invite#${token}`);
  await newPassword(page).fill(PASSWORD);
  pageLine.breakFor('documents', 'answer lost');
  await page.getByRole('button', { name: 'Сохранить и войти' }).click();
  await expect(page.getByText(/сервер не отвечает/i)).toBeVisible();
  pageLine.repair();
  expect((await access.signIn(person.phone, PASSWORD)).status).toBe(200);
  await openPage(page, stock.system.webUrl);
  // The browser may have got the session with the lost answer or not: both are the truth.
  const signIn = headingOf(page, SIGN_IN_HEADING);
  await expect(signIn.or(ownMark(page))).toBeVisible();
  if (await signIn.isVisible()) {
    await signInOnPage(page, { phone: person.phone, password: PASSWORD });
    await expectMorning(page);
  }
});

test('«Сотрудники»: everybody with position, number and way in; without being an owner nothing can be done there', async ({ page, stock }) => {
  const access = new Access(stock.system);
  const manager = await access.hire();
  const invited = await access.addUser({ position: 'повар' });
  await access.invite(invited.id);
  const none = await access.addUser({ position: 'пекарь' });
  await signedIn(page, stock, manager, 'employees');
  await expect(headingOf(page, 'Сотрудники')).toBeVisible();
  const main = page.getByRole('main');
  for (const person of [manager, invited, none]) {
    await expect(main).toContainText(person.name);
    await expect(main).toContainText(shownPhone(person.phone));
  }
  for (const words of [/может войти/i, /приглашён, ещё не входил/i, /входа нет/i]) await expect(main.getByText(words).first()).toBeVisible();
  const actions = /добавить сотрудника|исправить|дать ссылку|новая ссылка/i;
  await expect(main.getByRole('button', { name: actions }).or(main.getByRole('link', { name: actions }))).toHaveCount(0);
  await main.getByText(none.name).click();
  await expect(main.getByRole('button', { name: actions }).or(main.getByRole('link', { name: actions }))).toHaveCount(0);
});

test('the owner adds a person and gets a QR code and a link once; a new link replaces it', async ({ page, stock, context }) => {
  const access = new Access(stock.system);
  const owner = await access.hire();
  // A person of their own as owner: nobody of the group is signed in by a password here.
  await access.makeOwner(owner.id);
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const foreign: string[] = [];
  page.on('request', (request) => {
    if (!/^(http:\/\/127\.0\.0\.1:|data:|blob:)/.test(request.url())) foreign.push(request.url());
  });
  await signedIn(page, stock, owner, 'employees');
  const main = page.getByRole('main');
  const action = (name: RegExp) => main.getByRole('button', { name }).or(main.getByRole('link', { name })).first();
  await action(/добавить сотрудника/i).click();
  const [name, phone] = [personName('Анна'), newPhone()];
  await main.getByRole('textbox', { name: /имя/i }).fill(name);
  await main.getByRole('textbox', { name: /должность/i }).fill('пекарь');
  await main.getByRole('textbox', { name: /телефон|номер/i }).fill(`8${phone.slice(2)}`);
  await main.getByRole('button', { name: /добавить|пригласить|сохранить|записать/i }).click();

  const linkText = () => textWithFields(page);
  await expect.poll(linkText).toMatch(/\/invite#[A-Za-z0-9_-]{43}/);
  const first = linkIn(await linkText());
  expect(`${first.address}/`).toBe(stock.system.webUrl);
  const code = main.locator('svg, canvas, img').filter({ visible: true });
  const sizes = await code.evaluateAll((all) => all.map((one) => one.getBoundingClientRect().width));
  expect(Math.max(0, ...sizes), 'a QR code that a camera can read').toBeGreaterThanOrEqual(150);
  await expect(main).toContainText(/до |действует/i);
  await expect(main).not.toContainText(/прежняя ссылка/i);
  await action(/скопировать/i).click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(`${first.address}/invite#${first.token}`);
  await test.info().attach('the link', { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });

  await openPage(page, `${stock.system.webUrl}employees`);
  await expect(main).toContainText(name);
  await expect.poll(linkText, 'a link is shown only once').not.toContain(first.token);
  await main.getByRole('listitem').filter({ hasText: name }).getByRole('button', { name: /дать ссылку|новая ссылка/i }).click();
  await expect.poll(linkText).toMatch(/\/invite#/);
  const second = linkIn(await linkText());
  expect(second.token).not.toBe(first.token);
  await expect(main).toContainText(/прежняя ссылка больше не работает/i);
  expect((await access.look(first.token)).status).toBe(410);
  expect((await access.look(second.token)).status).toBe(200);
  expect(foreign, 'the code is drawn by the page itself').toEqual([]);
});
