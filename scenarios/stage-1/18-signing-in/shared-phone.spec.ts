import { randomUUID } from 'node:crypto';

import { Access, type SignedPerson, tokenOfReply } from '../../support/access.js';
import { headingOf, openSignedOut, ownMark, SIGN_IN_AGAIN, SIGN_IN_HEADING, signInOnPage, signOutOnPage, phoneField } from '../../support/access-pages.js';
import { expect, test } from '../../support/access-system.js';
import { query } from '../../support/database.js';
import { openPage } from '../../support/open-page.js';
import { putSession } from '../../support/sessions.js';
import { StockPages, WAREHOUSE } from '../../support/stock-pages.js';
import { CHICKEN, type StockSystem } from '../../support/stock-system.js';
import type { Named } from '../../support/stock-api.js';
import type { Page } from '@playwright/test';

/** One phone and two people, two tabs, and a session that ends in the middle of a form. */
test.describe.configure({ mode: 'default', timeout: 120_000 });
test.use({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true });

const DRAFT_KEY = 'rms:draft:goods_receipt';
const SILENT_SERVER_TIMEOUT_MS = 20_000;

interface Scene {
  readonly access: Access;
  readonly anna: SignedPerson;
  readonly boris: SignedPerson;
  readonly warehouse: Named;
  readonly pages: StockPages;
}

async function sceneOf(stock: StockSystem, page: Page): Promise<Scene> {
  const access = new Access(stock.system);
  const [anna, boris] = [await access.hireOwner({ name: `Анна ${randomUUID().slice(0, 8)}` }), await access.hireOwner({ name: `Борис ${randomUUID().slice(0, 8)}` })];
  return { access, anna, boris, warehouse: stock.newWarehouse(), pages: new StockPages(page, stock.system.webUrl) };
}

/** Anna opens the receipt and types. */
async function annaTypes({ anna, warehouse, pages }: Scene): Promise<void> {
  await openSignedOut(pages.page, `${pages.webUrl}stock/receipt`);
  await signInOnPage(pages.page, anna);
  await expect(pages.heading('stock/receipt')).toBeVisible();
  await pages.choose(WAREHOUSE, warehouse.name);
  await pages.fillLine({ item: CHICKEN, quantity: '9,5', price: '360' });
}

async function signInAs(scene: Scene, person: SignedPerson): Promise<void> {
  await signInOnPage(scene.pages.page, person);
  await expect(ownMark(scene.pages.page)).toBeVisible();
}

const authorsIn = ({ access }: Scene, warehouse: Named) =>
  query(access.container, `select u.name from rms.document_versions v join rms.users u on u.id = v.author_id where v.warehouse_id = '${warehouse.id}'`);

test('«Выйти» with a draft says so first; Boris gets an empty form, and Anna finds hers', async ({ page, pageLine, stock }) => {
  const scene = await sceneOf(stock, page);
  const { anna, boris, pages, warehouse } = scene;
  await annaTypes(scene);
  await ownMark(page).click();
  await page.getByRole('button', { name: 'Выйти', exact: true }).click();
  await expect(page.getByText(/не отправлено: приёмка/i)).toBeVisible();
  await expect(page.getByText(/запись дожд[её]тся вас в этой вкладке/i)).toBeVisible();
  await page.getByRole('button', { name: /всё равно выйти/i }).click();
  await expect(headingOf(page, SIGN_IN_HEADING)).toBeVisible();

  await openPage(page, `${pages.webUrl}stock/receipt`);
  await signInAs(scene, boris);
  await expect(pages.quantity()).toHaveValue('');
  await expect(pages.price()).toHaveValue('');
  await expect(page.getByText(anna.name)).toHaveCount(0);
  await signOutOnPage(page);
  await openPage(page, `${pages.webUrl}stock/receipt`);
  await signInAs(scene, anna);
  await expect(pages.quantity()).toHaveValue('9,5');
  await expect(pages.price()).toHaveValue('360');
  expect(pageLine.sent).toEqual([]);
  await pages.mainButton.tap();
  await expect.poll(() => authorsIn(scene, warehouse)).toBe(anna.name);
});

test('a receipt of unknown outcome is not shown to Boris and not sent for him; Anna repeats it with the same id', async ({ page, pageLine, stock }) => {
  const scene = await sceneOf(stock, page);
  const { anna, boris, pages, warehouse } = scene;
  await annaTypes(scene);
  pageLine.breakFor('documents', 'server silent');
  await pages.mainButton.tap();
  await pages.expectText(/повтор/i, SILENT_SERVER_TIMEOUT_MS);
  pageLine.repair();
  await signOutOnPage(page);

  await openPage(page, `${pages.webUrl}stock/receipt`);
  await signInAs(scene, boris);
  await expect(pages.quantity()).toHaveValue('');
  await pages.expectNoText(/повторить|неизвестно/i);
  expect(pageLine.sent, 'nothing has gone by itself').toHaveLength(1);
  await signOutOnPage(page);

  await openPage(page, `${pages.webUrl}stock/receipt`);
  await signInAs(scene, anna);
  await expect(pages.quantity()).toHaveValue('9,5');
  await pages.expectText(/повтор/i);
  await pages.mainButton.tap();
  await expect.poll(() => authorsIn(scene, warehouse)).toBe(anna.name);
  expect(pageLine.sent).toHaveLength(2);
  expect(pageLine.sent[1]?.body).toEqual(pageLine.sent[0]?.body);
});

test('two tabs: Boris has signed in in the other one, and what Anna’s form sends is not recorded as his', async ({ page, pageLine, stock }) => {
  const scene = await sceneOf(stock, page);
  const { anna, boris, pages, warehouse } = scene;
  await annaTypes(scene);
  // What a sign-in in another tab leaves in this browser, in one step: the form must not learn of it before it sends.
  await putSession(page.context(), pages.webUrl, tokenOfReply(await scene.access.signIn(boris.phone, boris.password)));

  await pages.mainButton.tap();

  await pages.expectText(/сейчас вош[её]л[^.]{0,5}Борис/i);
  expect(authorsIn(scene, warehouse), 'nothing is recorded').toBe('');
  expect(pageLine.sent[0]?.userId, 'the page says for whom it thinks it acts').toBe(anna.id);
  await expect(pages.quantity(), 'Boris has a form of his own').toHaveValue('');
});

test('a session that ends in the middle of a form: «Вход» says that what was typed is kept, and it is sent after', async ({ page, pageLine, stock }) => {
  const scene = await sceneOf(stock, page);
  const { access, anna, pages, warehouse } = scene;
  await annaTypes(scene);
  query(access.container, `delete from rms.user_sessions where user_id = '${anna.id}'`);
  await pages.mainButton.tap();

  await expect(headingOf(page, SIGN_IN_HEADING)).toBeVisible();
  await expect(page.getByText(SIGN_IN_AGAIN)).toBeVisible();
  expect(authorsIn(scene, warehouse)).toBe('');
  await signInAs(scene, anna);
  await expect(pages.quantity()).toHaveValue('9,5');
  await expect(pages.price()).toHaveValue('360');
  await pages.mainButton.tap();
  await expect.poll(() => authorsIn(scene, warehouse)).toBe(anna.name);
  expect(new Set(pageLine.sent.map(({ body }) => body['id'])).size, 'one document').toBe(1);
});

test('a session that ends while the outcome is unknown: the same document is repeated and counts once', async ({ page, pageLine, stock }) => {
  const scene = await sceneOf(stock, page);
  const { access, anna, pages, warehouse } = scene;
  await annaTypes(scene);
  pageLine.breakFor('documents', 'answer lost');
  await pages.mainButton.tap();
  await pages.expectText(/повтор/i, SILENT_SERVER_TIMEOUT_MS);
  pageLine.repair();
  query(access.container, `delete from rms.user_sessions where user_id = '${anna.id}'`);
  await pages.mainButton.tap();
  await expect(headingOf(page, SIGN_IN_HEADING)).toBeVisible();
  await signInAs(scene, anna);
  await expect(pages.quantity()).toHaveValue('9,5');
  await pages.mainButton.tap();
  await pages.expectText(/стало/i);
  expect(authorsIn(scene, warehouse)).toBe(anna.name);
  expect(new Set(pageLine.sent.map(({ body }) => body['id'])).size).toBe(1);
  expect((await stock.onlyRow(warehouse))?.quantity).toBe('9.5');
});

test('a draft of the version before goes to the person whom it names, and to nobody else', async ({ page, stock }) => {
  const scene = await sceneOf(stock, page);
  const { anna, boris, pages, warehouse } = scene;
  const item = await stock.item();
  const draft = { id: randomUUID(), entered: { userId: anna.id, warehouseId: warehouse.id, lines: [{ key: 'line-1', stockItemId: item.id, quantity: '9,5', price: '360' }] } };
  await page.addInitScript(
    ([key, value]) => {
      const mark = 'scenario:draft-is-left';
      if (sessionStorage.getItem(mark) !== null) return;
      sessionStorage.setItem(mark, 'yes');
      sessionStorage.setItem(key, value);
    },
    [DRAFT_KEY, JSON.stringify(draft)] as const,
  );
  await openSignedOut(page, `${pages.webUrl}stock/receipt`);
  await signInAs(scene, boris);
  await expect(pages.quantity()).toHaveValue('');
  await signOutOnPage(page);
  await openPage(page, `${pages.webUrl}stock/receipt`);
  await signInAs(scene, anna);
  await expect(pages.quantity()).toHaveValue('9,5');
  await expect(pages.price()).toHaveValue('360');
});

test('while the server is away a signed-in person keeps the form and is not shown «Вход»', async ({ page, pageLine, stock }) => {
  const scene = await sceneOf(stock, page);
  const { pages } = scene;
  await annaTypes(scene);
  pageLine.breakFor('questions', 'server silent');
  pageLine.breakFor('documents', 'server silent');
  // Also the question who is signed in, which the line of the scenario lets through.
  await page.route('**/api/session', (route) => route.abort('connectionrefused'));
  await pages.mainButton.tap();
  await pages.expectText(/сервер не отвечает/i, SILENT_SERVER_TIMEOUT_MS);
  await expect(phoneField(page)).toHaveCount(0);
  await expect(pages.quantity()).toHaveValue('9,5');
  await openPage(page, page.url());
  await pages.expectText(/сервер не отвечает/i, SILENT_SERVER_TIMEOUT_MS);
  await expect(phoneField(page)).toHaveCount(0);
});
