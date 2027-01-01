import { DATABASE_DOWN, LOADING, SERVER_SILENT } from '../../support/app-page.js';
import * as prepared from '../../support/prepared-structure.js';
import { findSmallButtons, measureTextContrast, MIN_CONTRAST, PHONE_WIDTH } from '../../support/readability.js';
import { COMMON as COMMON_WORDS, StructurePages } from '../../support/structure-pages.js';
import { expect, test } from '../../support/structure-system.js';

/** Every state of the page «Структура группы» and what it says. The structure is prepared, only there it is known whole. */
test.describe.configure({ mode: 'default', timeout: 60_000 });
test.use({ viewport: { width: PHONE_WIDTH, height: 740 }, isMobile: true, hasTouch: true, timezoneId: 'Europe/Moscow' });

const STRUCTURE = '/api/structure';
const { FULL_STRUCTURE, ONE_ENTITY, EMPTY_STRUCTURE, NORTH, SOUTH, VENUE, FIRST_ENTITY, SECOND_ENTITY } = prepared;
const literal = (text: string) => new RegExp(text.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`));

test('every city with its venues, their address, brands and warehouses, then the common warehouses, brands and legal entities', async ({ page, pageLine, stock }) => {
  pageLine.answerWith({ [STRUCTURE]: FULL_STRUCTURE });
  const pages = new StructurePages(page, stock.system.webUrl);
  await pages.openStructure();
  for (const name of [NORTH.name, SOUTH.name, VENUE.name, VENUE.address, 'Лапоть Блины', 'Кухня блинной', 'Бар блинной', prepared.COMMON.name, FIRST_ENTITY.name, SECOND_ENTITY.name]) await pages.expectText(literal(name));
  await pages.expectText(/общие склады/i);
  await pages.expectText(/бренды/i);
  await pages.expectText(/юридические лица/i);
  await pages.expectText(new RegExp(`${SOUTH.name}[^]{0,60}(нет заведений|заведений (здесь |пока |ещё )*нет|ни одного заведения)`, 'i'));
  await pages.waitForBlock([/Бар блинной/, literal(SECOND_ENTITY.name)]);
  for (const href of [`venue/${VENUE.id}`, `city/${SOUTH.id}`, `warehouse/${prepared.COMMON.id}`, `legal-entity/${FIRST_ENTITY.id}`, 'brand/']) await expect(page.locator(`a[href^="/structure/${href}"]`).first(), href).toBeVisible();
});

test('with one legal entity no warehouse names its owner, and without a common warehouse there is no such part', async ({ page, pageLine, stock }) => {
  pageLine.answerWith({ [STRUCTURE]: ONE_ENTITY });
  const pages = new StructurePages(page, stock.system.webUrl);
  await pages.openStructure();
  await pages.expectText(/Кухня блинной/);
  await pages.expectNoText(COMMON_WORDS);
  expect((await pages.findBlock(/Кухня блинной/))?.text).not.toMatch(literal(FIRST_ENTITY.name));
});

test('an empty structure says what is missing before a venue can be added', async ({ page, pageLine, stock }) => {
  pageLine.answerWith({ [STRUCTURE]: EMPTY_STRUCTURE });
  const pages = new StructurePages(page, stock.system.webUrl);
  await pages.openForm('venue').catch(() => undefined);
  await pages.expectText(/(сначала|нет ни одного|пока нет|ещё нет)[^]{0,80}(город|бренд)|(город|бренд)[^]{0,80}(сначала|нет)/i);
  await expect(pages.link(/добавить город|новый город/i)).toBeVisible();
  await expect(pages.link(/добавить бренд|новый бренд/i)).toBeVisible();
});

test('a new venue is asked whose its warehouse is only if there are several legal entities', async ({ page, pageLine, stock }) => {
  pageLine.answerWith({ [STRUCTURE]: ONE_ENTITY });
  const pages = new StructurePages(page, stock.system.webUrl);
  await pages.openForm('venue');
  await expect(pages.brandBox('Лапоть Блины')).toBeVisible();
  await expect(pages.choice(/юридическ|юрлиц/i)).toHaveCount(0);
  await pages.signIn('Ольга Соколова');
  await pages.nameField.fill('Чайная');
  await pages.choose(/город/i, NORTH.name);
  await pages.address.fill('ул. Мира, 1');
  await pages.brandBox('Лапоть Блины').check();
  pageLine.answerWith({ 'POST /api/venues': { id: 'ff000000-0000-4000-8000-000000000099' } });
  await pages.mainButton.tap();
  await expect.poll(() => pageLine.sent.length).toBe(1);
  expect(pageLine.sent[0]?.body).toMatchObject({ warehouse: { legalEntityId: FIRST_ENTITY.id, name: 'Склад Чайная' }, brandIds: ['ff000000-0000-4000-8000-000000000012'], cityId: NORTH.id });
  pageLine.answerWith({ [STRUCTURE]: FULL_STRUCTURE });
  await pages.openForm('warehouse');
  await expect(pages.choice(/юридическ|юрлиц/i)).toBeVisible();
});

test('loading, a silent server and a database that is away are told as everywhere', async ({ page, pageLine, stock }) => {
  pageLine.answerWith({ [STRUCTURE]: FULL_STRUCTURE });
  const release = pageLine.holdQuestions(STRUCTURE);
  const pages = new StructurePages(page, stock.system.webUrl);
  await pages.openStructure();
  await pages.expectText(LOADING);
  release();
  await pages.expectText(literal(VENUE.name));
  pageLine.breakFor('questions', 'database down');
  await pages.expectText(DATABASE_DOWN, 20_000);
  pageLine.breakFor('questions', 'server silent');
  await pages.expectText(SERVER_SILENT, 20_000);
  pageLine.repair();
  pageLine.answerWith({ [STRUCTURE]: { ...FULL_STRUCTURE, venues: [{ ...VENUE, name: 'Уже другое имя' }] } });
  await pages.expectText(/Уже другое имя/, 20_000);
});

for (const scheme of ['light', 'dark'] as const) {
  test(`the structure and the form of a venue are readable and easy to tap in the ${scheme} theme`, async ({ page, pageLine, stock }) => {
    await page.emulateMedia({ colorScheme: scheme });
    pageLine.answerWith({ [STRUCTURE]: FULL_STRUCTURE });
    const pages = new StructurePages(page, stock.system.webUrl);
    const structure = async () => {
      await pages.openStructure();
      await pages.expectText(literal(NORTH.name));
    };
    const form = async () => {
      await pages.openForm('venue');
      await expect(pages.brandBox('Лапоть Блины')).toBeVisible();
    };
    for (const open of [structure, form]) {
      await open();
      const faint = (await measureTextContrast(page)).filter(({ ratio }) => ratio < MIN_CONTRAST);
      expect.soft(faint).toEqual([]);
      expect.soft(await findSmallButtons(page)).toEqual([]);
    }
  });
}
