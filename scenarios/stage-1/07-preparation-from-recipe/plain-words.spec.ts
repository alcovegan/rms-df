import { setTimeout as sleep } from 'node:timers/promises';

import type { Page } from '@playwright/test';

import { LOADING } from '../../support/app-page.js';
import { take } from '../../support/kitchen-api.js';
import { INGREDIENT, KitchenPages, named, PREPARATION } from '../../support/kitchen-pages.js';
import { expect, type Kitchen, test } from '../../support/kitchen-system.js';
import { PHONE_WIDTH } from '../../support/readability.js';
import { documentLine, documentOf, minutesAgo } from '../../support/stock-api.js';
import { shownQuantity, WAREHOUSE, WHO } from '../../support/stock-pages.js';
import { ANNA } from '../../support/stock-system.js';

/** What the pages say has to be true at every moment, also in rare cases. */
test.describe.configure({ mode: 'default', timeout: 90_000 });
test.use({ viewport: { width: PHONE_WIDTH, height: 740 }, isMobile: true, hasTouch: true });

const PREPARATIONS = '/api/preparations';
const REACTION_MS = 500;
/** The usual pause of this question is half a minute, so whoever asks earlier has a reason. */
const AT_ONCE_MS = 2_000;
/** A message, and not the whole form with everything that its lists offer. */
const MESSAGE_LENGTH = 200;

function pagesOf(kitchen: Kitchen, page: Page): KitchenPages {
  return new KitchenPages(page, kitchen.stock.system.webUrl);
}

test('a correction that changes no cost does not say that the goods are gone', async ({ kitchen, page, stock }) => {
  const [chicken, warehouse] = [await kitchen.goods(), stock.newWarehouse()];
  const opening = documentOf(warehouse, [documentLine(chicken, '0', '300')], { happenedAt: minutesAgo(20) });
  await stock.record('stocktake', opening);
  await stock.record('goods_receipt', documentOf(warehouse, [documentLine(chicken, '5', '360')], { happenedAt: minutesAgo(10) }));
  const pages = pagesOf(kitchen, page);
  await pages.openCorrection(opening.id);
  await pages.choose(WHO, ANNA);
  await pages.price().fill('350');
  await pages.mainButton.tap();

  await pages.expectText(/не изменил/i);
  await pages.expectNoText(/уже нет|такого товара|закончил/i);
  expect(await stock.onlyRow(warehouse)).toMatchObject({ quantity: '5', cost: '1800', averagePrice: '360' });
  expect((await kitchen.api.document(opening.id)).version).toBe(2);
});

/** A cook has filled in the form, and only the button is left. */
async function readyToCook(kitchen: Kitchen, page: Page, output: string, received: string) {
  const { stock } = kitchen;
  const [oil, sauce] = await Promise.all([kitchen.goods('l'), kitchen.preparation()]);
  const recipe = await kitchen.recipe(sauce, output, [take(oil, '1')]);
  const warehouse = stock.newWarehouse();
  await stock.record('goods_receipt', documentOf(warehouse, [documentLine(oil, received, '250')], { happenedAt: minutesAgo(5) }));
  const pages = pagesOf(kitchen, page);
  await pages.open('stock/cooking');
  await pages.choose(WHO, ANNA);
  await pages.choose(WAREHOUSE, warehouse.name);
  await pages.choose(PREPARATION, sauce.name);
  return { oil, sauce, recipe, warehouse, pages };
}

test('after «the recipe has changed» the earlier one is not shown as the new one', async ({ kitchen, page, pageLine, stock }) => {
  const { oil, sauce, warehouse, pages } = await readyToCook(kitchen, page, '1', '9');
  await pages.made.fill('2');
  await pages.expectNeed(oil, '2', '9');
  pageLine.answerWith({ [PREPARATIONS]: (await stock.api.ask(PREPARATIONS)).body });
  await kitchen.recipe(sauce, '1', [take(oil, '1.5')]);
  const release = pageLine.holdQuestions(PREPARATIONS);
  pageLine.forgetAnswers();
  const asked = () => pageLine.asked.filter((address) => address === PREPARATIONS).length;
  const before = asked();

  await pages.mainButton.tap();

  await expect.poll(asked, { message: 'the page asks at once', timeout: AT_ONCE_MS }).toBeGreaterThan(before);
  await pages.expectText(/рецептур[а-яё]* измени/i);
  await pages.expectText(LOADING);
  await pages.expectNoText(shownQuantity('2', 'l'));
  if ((await pages.mainButton.count()) > 0 && (await pages.mainButton.isEnabled())) await pages.mainButton.tap();
  await sleep(REACTION_MS);
  expect(pageLine.sent, 'nobody has seen the new recipe yet').toHaveLength(1);

  release();
  await pages.expectNeed(oil, '3', '9');
  await expect(pages.made).toHaveValue('2');
  await pages.mainButton.tap();
  await expect.poll(async () => (await kitchen.rows(warehouse)).get(sauce.id)).toMatchObject({ quantity: '2', cost: '750' });
});

test('the cooking page asks for the stock all the time, and for the recipes seldom', async ({ kitchen, page, pageLine }) => {
  const { pages, oil } = await readyToCook(kitchen, page, '1', '9');
  await pages.made.fill('2');
  await pages.expectNeed(oil, '2', '9');
  const count = (part: string) => pageLine.asked.filter((address) => address.startsWith(part)).length;
  const before = { recipes: count(PREPARATIONS), stock: count('/api/warehouses/') };

  await sleep(10_000);

  expect(count('/api/warehouses/') - before.stock).toBeGreaterThanOrEqual(2);
  expect(count(PREPARATIONS) - before.recipes).toBeLessThanOrEqual(1);
});

test('two numbers that look the same are not said to be different without a word', async ({ kitchen, page, pageLine, stock }) => {
  // A third of a litre is needed.
  const { oil, warehouse, pages } = await readyToCook(kitchen, page, '3', '1');
  const isLackingByLittle = [named(oil), /не хватает/i, /меньше 0,001 л/];
  await pages.made.fill('1');
  await pages.expectNeed(oil, '0.333', '1');
  const stockAddress = `/api/warehouses/${warehouse.id}/stock`;
  pageLine.answerWith({ [stockAddress]: (await stock.api.ask(stockAddress)).body });
  const other = await kitchen.preparation();
  await kitchen.cook(warehouse, await kitchen.recipe(other, '1', [take(oil, '0.667')]), '1');

  await pages.mainButton.tap();
  await pages.waitForBlock(isLackingByLittle);

  await test.step('and before anything is sent', async () => {
    pageLine.forgetAnswers();
    await pages.open('stock/cooking');
    if ((await pages.made.inputValue()) === '') await pages.made.fill('1');
    await pages.waitForBlock(isLackingByLittle);
    expect(pageLine.sent).toHaveLength(1);
  });
});

test('another preparation in a new recipe: the page says whose ingredients are still there', async ({ kitchen, page }) => {
  const [oil, salt, sauce, bare, other] = await Promise.all([
    kitchen.goods('l'),
    kitchen.goods(),
    kitchen.preparation(),
    kitchen.preparation(),
    kitchen.preparation(),
  ]);
  await kitchen.recipe(sauce, '2', [take(oil, '1.2')]);
  await kitchen.recipe(other, '5', [take(salt, '0.3')]);
  const pages = pagesOf(kitchen, page);
  const expectRemains = async (from: { readonly name: string }) => {
    const { text } = await pages.waitForBlock([/остал/i, named(from)]);
    expect(text.length, text).toBeLessThan(MESSAGE_LENGTH);
  };
  const expectNoRemains = () => expect.poll(() => pages.text()).not.toMatch(/остались от/i);

  await pages.open('recipes/new');
  await pages.choose(PREPARATION, sauce.name);
  await expect(pages.taken()).toHaveValue('1,2');
  await test.step('nothing has been changed: the other recipe takes its place', async () => {
    await pages.choose(PREPARATION, other.name);
    await expect(pages.taken()).toHaveValue('0,3');
    await expect(pages.output).toHaveValue('5');
    await expectNoRemains();
  });

  await test.step('changed, and the new one has no recipe', async () => {
    await pages.choose(PREPARATION, sauce.name);
    await pages.taken().fill('1,25');
    await pages.choose(PREPARATION, bare.name);
    await expect(pages.taken()).toHaveValue('1,25');
    await expectRemains(sauce);
    await pages.choose(PREPARATION, sauce.name);
    await expectNoRemains();
    await pages.choose(PREPARATION, bare.name);
    await expectRemains(sauce);
    await pages.open('recipes/new');
    await expectRemains(sauce);
    await expect(pages.taken()).toHaveValue('1,25');
    await pages.action(/начать заново/i).tap();
    await expect(pages.output).toHaveValue('');
    await expect(pages.taken()).toHaveValue('');
    expect(await pages.takenCount).toBe(1);
    expect(await pages.chosen(INGREDIENT)).not.toContain(oil.name);
    await expectNoRemains();
    expect(await pages.chosen(PREPARATION)).toContain(bare.name);
  });

  await test.step('changed, and the new one has a recipe', async () => {
    await pages.choose(PREPARATION, sauce.name);
    await expect(pages.taken()).toHaveValue('1,2');
    await pages.output.fill('3');
    await pages.choose(PREPARATION, other.name);
    await expectRemains(sauce);
    await pages.action(/начать с действующей/i).tap();
    await expect(pages.taken()).toHaveValue('0,3');
    await expect(pages.output).toHaveValue('5');
    await expectNoRemains();
  });
});
