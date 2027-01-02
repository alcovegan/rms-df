import type { Page } from '@playwright/test';

import { attachOutputOnFailure } from '../../support/fixtures.js';
import { NO_TILL } from '../../support/morning-pages.js';
import { createGroup, startOwnSystem, waitPastMidnight } from '../../support/morning-system.js';
import { expectNotReloaded, markAsLoadedOnce } from '../../support/open-page.js';
import { PHONE_WIDTH } from '../../support/readability.js';
import { PAGE_UPDATE_TIMEOUT_MS } from '../../support/status-page.js';
import { StockPages, WAREHOUSE, WHO } from '../../support/stock-pages.js';
import { CHICKEN, expect, OLGA, type StockSystem, test } from '../../support/stock-system.js';
import { START_TIMEOUT_MS } from '../../support/system.js';
import { ADD_ACTIONS, ENTER_OPENING, FIXED_HERE_NOT, type FormKind, FROM_WHOSE_NAME, RENAMED_EVERYWHERE, StructurePages, TILL_LATER, WAY_IN } from '../../support/structure-pages.js';
import { StructureApi } from '../../support/structure-api.js';

/**
 * The owner opens the first venue of the group with a phone, of the training group М, from a new city to the opening balance. The scenarios go
 * one after the other in a system of their own.
 */
test.describe.configure({ mode: 'serial', timeout: 120_000 });
test.use({ viewport: { width: PHONE_WIDTH, height: 740 }, isMobile: true, hasTouch: true, timezoneId: 'Europe/Moscow' });

const CITY = 'Заречный';
const BRAND = 'Пышка';
const ENTITY = 'ООО «Пышка»';
const VENUE = 'Кофейня на Мира';
const WAREHOUSE_NAME = `Склад ${VENUE}`;
const NEW_NAME = 'Кофейня на проспекте Мира';
/** Of group M. */
const OLD_ENTITY = 'ООО «Лукошко»';

let own: StockSystem | undefined;

test.beforeAll(async ({ checkout }) => {
  test.setTimeout(START_TIMEOUT_MS);
  await waitPastMidnight();
  own = await startOwnSystem(checkout);
  await createGroup(own);
});
test.afterEach(async ({}, testInfo) => {
  if (own) await attachOutputOnFailure(testInfo, own.system);
});
test.afterAll(() => own?.system.destroy());

function running(): StockSystem {
  if (!own) throw new Error('The system of this file has not been started');
  return own;
}
const pagesOf = (page: Page) => new StructurePages(page, running().system.webUrl);
const api = () => new StructureApi(running().system.ports.server);
const keep = async (page: Page, name: string) => test.info().attach(name, { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });

/** From «Структура» by the button, one field and the record button. */
async function addByName(pages: StructurePages, kind: FormKind, name: string): Promise<void> {
  await pages.openStructure();
  await pages.action(ADD_ACTIONS[kind]).first().tap();
  await pages.signIn(OLGA);
  await pages.nameField.fill(name);
  if (kind === 'legal-entity') await pages.expectText(FROM_WHOSE_NAME);
  await pages.mainButton.tap();
  await recorded(name);
  await pages.expectText(new RegExp(name));
}

/** Waits until the structure has the name. */
async function recorded(name: string): Promise<void> {
  await expect.poll(async () => Object.values(await api().structure()).flat().map((one: { readonly name: string }) => one.name)).toContain(name);
}

test('the way in is a link of the card «Заведения», and the structure has all the actions', async ({ page }) => {
  const pages = pagesOf(page);
  await pages.openMorning();
  // The cards about shortages and the goods to look at come a moment later and push the link down, away from the finger.
  await page.waitForLoadState('networkidle');
  await pages.link(WAY_IN).tap();
  await expect(pages.structureHeading).toBeVisible();
  await expect(page).toHaveURL(`${running().system.webUrl}structure`);
  await expect(page.getByRole('banner').getByRole('link', { name: 'Утро', exact: true })).toHaveAttribute('aria-current', /.+/);
  for (const [kind, name] of Object.entries(ADD_ACTIONS)) await expect.soft(pages.action(name).first(), kind).toBeVisible();
  await keep(page, 'the structure');
});

test('the owner adds a city and a brand', async ({ page }) => {
  const pages = pagesOf(page);
  await addByName(pages, 'city', CITY);
  await addByName(pages, 'brand', BRAND);
});

test('a venue with a new city added on the way keeps what was typed, and is not asked about the only legal entity', async ({ page }) => {
  const pages = pagesOf(page);
  await pages.openForm('venue');
  await pages.signIn(OLGA);
  await pages.nameField.fill(VENUE);
  await expect(pages.warehouseName).toHaveValue(WAREHOUSE_NAME);
  await pages.address.fill('ул. Мира, 1');
  await pages.brandBox(BRAND).check();
  await expect(pages.choice(/юридическ|юрлиц/i)).toHaveCount(0);

  await pages.link(/добавить город|новый город/i).tap();
  await expect(page).toHaveURL(/structure\/new\/city/);
  await pages.nameField.fill('Нижний Бор');
  await pages.mainButton.tap();
  await recorded('Нижний Бор');
  await pages.openForm('venue');
  await expect(pages.nameField).toHaveValue(VENUE);
  await expect(pages.address).toHaveValue('ул. Мира, 1');
  await expect(pages.brandBox(BRAND)).toBeChecked();

  await pages.choose(/город/i, 'Нижний Бор');
  await keep(page, 'the venue before recording');
  await pages.mainButton.tap();
  await pages.expectText(ENTER_OPENING);
  await pages.expectText(TILL_LATER);
  await pages.expectText(new RegExp(VENUE));
  await keep(page, 'the venue is added');
  const { venues, warehouses, cities, legalEntities } = await api().structure();
  const venue = venues.find(({ name }) => name === VENUE);
  expect(venue).toMatchObject({ address: 'ул. Мира, 1', cityId: cities.find(({ name }) => name === 'Нижний Бор')?.id });
  expect(warehouses).toContainEqual(expect.objectContaining({ name: WAREHOUSE_NAME, venueId: venue?.id, legalEntityId: legalEntities[0]?.id }));
});

test('its warehouse is chosen for the opening balance, and the morning shows the venue without a till', async ({ page }) => {
  // Another venue, so that the chosen warehouse is not simply the first one.
  const pages = pagesOf(page);
  await pages.openForm('venue');
  await pages.nameField.fill('Амбар на Лугу');
  await pages.choose(/город/i, CITY);
  await pages.address.fill('ул. Луговая, 2');
  await pages.brandBox(BRAND).check();
  await pages.mainButton.tap();
  await pages.link(ENTER_OPENING).tap();
  const stockPages = new StockPages(page, running().system.webUrl);
  await expect(stockPages.heading('stock/opening')).toBeVisible();
  expect(await stockPages.chosen(WAREHOUSE)).toContain('Склад Амбар на Лугу');
  await stockPages.choose(WHO, OLGA);
  await stockPages.fillLine({ item: CHICKEN, quantity: '10', price: '50' });
  await stockPages.mainButton.tap();
  const warehouse = (await api().structure()).warehouses.find(({ name }) => name === 'Склад Амбар на Лугу');
  if (!warehouse) throw new Error('The venue came with its warehouse');
  await expect.poll(async () => (await running().api.stock(warehouse)).map(({ quantity }) => quantity)).toEqual(['10']);

  await pages.openMorning();
  const row = await pages.waitForBlock([new RegExp(VENUE), NO_TILL]);
  expect(row.text).toMatch(/Нижний Бор/);
  await keep(page, 'the morning');
});

test('the structure shows everything, and a correction is there on the open pages without a reload', async ({ page, context }) => {
  const pages = pagesOf(page);
  await pages.openStructure();
  for (const text of [CITY, 'Нижний Бор', VENUE, 'ул. Мира, 1', BRAND, OLD_ENTITY, WAREHOUSE_NAME]) await pages.expectText(new RegExp(text));
  await pages.expectNoText(/общие склады/i);
  const morningPage = pagesOf(await context.newPage());
  await morningPage.openMorning();
  await morningPage.expectText(new RegExp(VENUE));
  await markAsLoadedOnce(morningPage.page);

  const { venues } = await api().structure();
  await pages.openForm('venue', venues.find(({ name }) => name === VENUE)?.id);
  await pages.expectText(FIXED_HERE_NOT);
  await expect(pages.nameField).toHaveValue(VENUE);
  await expect(pages.warehouseName).toHaveCount(0);
  await expect(pages.brandBox(BRAND)).toHaveCount(0);
  await pages.nameField.fill(NEW_NAME);
  await pages.expectText(RENAMED_EVERYWHERE);
  await pages.mainButton.tap();
  await morningPage.expectText(new RegExp(NEW_NAME), PAGE_UPDATE_TIMEOUT_MS);
  await expectNotReloaded(morningPage.page);
});

test('a second legal entity is added with its explanation, and the journal tells what was done', async ({ page }) => {
  const pages = pagesOf(page);
  await addByName(pages, 'legal-entity', ENTITY);
  await pages.openForm('venue');
  await expect(pages.choice(/юридическ|юрлиц/i)).toBeVisible();
  await pages.open('journal');
  await pages.expectText(new RegExp(`заведение добавлено: «?${VENUE}`, 'i'));
  await pages.expectText(new RegExp(`название исправлено: было «${VENUE}», стало «${NEW_NAME}»`, 'i'));
  await pages.expectNoText(/structure_|undefined|\[object/);
  await keep(page, 'the journal');
});
