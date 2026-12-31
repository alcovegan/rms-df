import { setTimeout as sleep } from 'node:timers/promises';

import { PHONE_WIDTH } from '../../support/readability.js';
import { OLGA } from '../../support/stock-system.js';
import { CHANGED, StructurePages, TAKEN } from '../../support/structure-pages.js';
import { ownName } from '../../support/structure-api.js';
import { expect, test } from '../../support/structure-system.js';

/** The forms of the structure promise what all forms promise. */
test.describe.configure({ mode: 'default', timeout: 90_000 });
test.use({ viewport: { width: PHONE_WIDTH, height: 740 }, isMobile: true, hasTouch: true, timezoneId: 'Europe/Moscow' });

const SILENT_SERVER_TIMEOUT_MS = 20_000;
const SECOND_ANSWER_MS = 1_000;

for (const trouble of ['answer lost', 'server hangs'] as const) {
  test(`${trouble}: adding a venue can be repeated, also after loading again, and makes one venue`, async ({ page, pageLine, founder, stock }) => {
    const [city, brand] = [await founder.city(), await founder.brand()];
    const entity = (await founder.api.structure()).legalEntities[0] ?? (await founder.legalEntity());
    await founder.legalEntity();
    const pages = new StructurePages(page, stock.system.webUrl);
    const name = ownName('Повтор');
    await pages.openForm('venue');
    await pages.who(OLGA);
    await pages.nameField.fill(name);
    await pages.choose(/город/i, city.name);
    await pages.address.fill('ул. Тихая, 3');
    await pages.brandBox(brand.name).check();
    await pages.choose(/юридическ|юрлиц/i, entity.name);
    pageLine.breakFor('documents', trouble);
    await pages.mainButton.tap();
    await expect(pages.mainButton).toHaveText(/повтор/i, { timeout: SILENT_SERVER_TIMEOUT_MS });
    pageLine.repair();
    await pages.openForm('venue');
    await expect(pages.nameField).toHaveValue(name);
    await pages.whoAgain(OLGA);
    await pages.mainButton.tap();
    await expect.poll(() => pageLine.sent.length).toBe(2);
    await expect.poll(async () => (await founder.api.structure()).venues.map((venue) => venue.name)).toContain(name);
    const [first, second, ...more] = pageLine.sent;
    expect(more).toEqual([]);
    expect(second, 'the same venue').toEqual(first);
    expect((await founder.api.structure()).venues.filter((venue) => venue.name === name)).toHaveLength(1);
    expect(await founder.api.entries(name)).toHaveLength(1);
  });
}

test('two quick taps add one city, and what was typed stays in the tab until then', async ({ page, pageLine, founder, stock }) => {
  const pages = new StructurePages(page, stock.system.webUrl);
  const name = ownName('Дважды');
  await pages.openForm('city');
  await pages.who(OLGA);
  await pages.nameField.fill(name);
  await pages.openForm('city');
  await expect(pages.nameField).toHaveValue(name);
  await pages.whoAgain(OLGA);
  const box = await pages.mainButton.boundingBox();
  if (!box) throw new Error('The button is on the screen');
  const release = pageLine.hold();
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  release();
  await expect.poll(async () => (await founder.api.structure()).cities.map((city) => city.name)).toContain(name);
  await sleep(SECOND_ANSWER_MS);
  expect((await founder.api.structure()).cities.filter((city) => city.name === name)).toHaveLength(1);
  expect(new Set(pageLine.sent.map(({ body }) => body['id'])).size).toBe(1);
});

test('a taken name is told at the field with the name that is there already, and another one is recorded', async ({ page, founder, stock }) => {
  const city = await founder.city();
  const pages = new StructurePages(page, stock.system.webUrl);
  await pages.openForm('city');
  await pages.who(OLGA);
  await pages.nameField.fill(`  ${city.name.toUpperCase()}`);
  await pages.mainButton.tap();
  await expect.poll(async () => (await pages.textsNear(pages.nameField)).join(' ')).toMatch(TAKEN);
  await pages.expectText(new RegExp(city.name));
  await expect(pages.nameField).toHaveValue(new RegExp(city.name.toUpperCase()));
  const other = ownName('Свободный');
  await pages.nameField.fill(other);
  await pages.mainButton.tap();
  await expect.poll(async () => (await founder.api.structure()).cities.map(({ name }) => name)).toContain(other);
});

test('somebody else has renamed it meanwhile: the page says what it is now, and what was typed stays', async ({ page, founder, stock }) => {
  const city = await founder.city();
  const pages = new StructurePages(page, stock.system.webUrl);
  await pages.openForm('city', city.id);
  await expect(pages.nameField).toHaveValue(city.name);
  await pages.who(OLGA);
  const [mine, theirs] = [ownName('Моё'), ownName('Чужое')];
  await pages.nameField.fill(mine);
  expect((await founder.api.put('city', city.id, { name: theirs, seen: { name: city.name } }, await founder.user())).status).toBe(200);
  await pages.mainButton.tap();
  await pages.expectText(CHANGED);
  await pages.expectText(new RegExp(theirs));
  await expect(pages.nameField).toHaveValue(mine);
  expect((await founder.api.structure()).cities.find(({ id }) => id === city.id)?.name).toBe(theirs);
});

test('the name of the warehouse follows the name of the venue until somebody types there', async ({ page, stock }) => {
  const pages = new StructurePages(page, stock.system.webUrl);
  await pages.openForm('venue');
  await pages.nameField.fill('Блинная');
  await expect(pages.warehouseName).toHaveValue('Склад Блинная');
  await pages.nameField.fill('Блинная у пруда');
  await expect(pages.warehouseName).toHaveValue('Склад Блинная у пруда');
  await pages.warehouseName.fill('Погреб');
  await pages.nameField.fill('Пельменная');
  await expect(pages.warehouseName).toHaveValue('Погреб');
});

test('a warehouse of the whole group is added from the page, for the legal entity that is chosen', async ({ page, founder, stock }) => {
  const entity = await founder.legalEntity();
  const pages = new StructurePages(page, stock.system.webUrl);
  const name = ownName('Центральный');
  await pages.openForm('warehouse');
  await pages.who(OLGA);
  await pages.nameField.fill(name);
  await pages.choose(/где|заведени/i, 'Общий склад группы');
  await pages.choose(/юридическ|юрлиц/i, entity.name);
  await pages.mainButton.tap();
  await expect.poll(async () => (await founder.api.structure()).warehouses).toContainEqual(expect.objectContaining({ name, venueId: null, legalEntityId: entity.id }));
});
