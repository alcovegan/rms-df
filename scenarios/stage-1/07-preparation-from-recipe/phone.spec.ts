import type { Page } from '@playwright/test';

import { ADVICE } from '../../support/status-page.js';
import { cookingOf, dayAfter, take } from '../../support/kitchen-api.js';
import { INGREDIENT, KitchenPages, named, PREPARATION } from '../../support/kitchen-pages.js';
import { expect, FOR_SAUCE, type Kitchen, OLIVE_OIL, SAUCE, test } from '../../support/kitchen-system.js';
import { PHONE_WIDTH } from '../../support/readability.js';
import { shownDay } from '../../support/shifts-page.js';
import { documentLine, documentOf, minutesAgo, type Named } from '../../support/stock-api.js';
import { HEADINGS, ITEM, shownAverage, shownMoney, shownQuantity, WAREHOUSE, WHO } from '../../support/stock-pages.js';
import { ANNA, OLGA, PETR } from '../../support/stock-system.js';

/** A cook, a manager and an owner with a phone. Everything here goes through the real server and database. */
test.describe.configure({ mode: 'default', timeout: 90_000 });
test.use({ viewport: { width: PHONE_WIDTH, height: 740 }, isMobile: true, hasTouch: true });

function pagesOf(kitchen: Kitchen, page: Page): KitchenPages {
  return new KitchenPages(page, kitchen.stock.system.webUrl);
}

async function keep(page: Page, name: string): Promise<void> {
  await test.info().attach(name, { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });
}

test('S2: from the opening balances to the sauce, its price on the stock and the entry of the journal', async ({ kitchen, page, pageLine, stock }) => {
  const warehouse = stock.newWarehouse();
  const pages = pagesOf(kitchen, page);
  await pages.open('stock');
  await pages.choose(WAREHOUSE, warehouse.name);

  await test.step('exactly the goods for 600 roubles and a little more oil', async () => {
    await pages.startDocument('stock/opening');
    await pages.choose(WHO, ANNA);
    for (const [index, { name, quantity, price }] of FOR_SAUCE.entries()) {
      if (index > 0) await pages.addLine();
      await pages.fillLine({ item: name, quantity: name === OLIVE_OIL ? '2' : quantity, price }, index);
    }
    await pages.mainButton.tap();
    await expect.poll(() => stock.api.stock(warehouse)).toHaveLength(FOR_SAUCE.length);
  });

  await test.step('what will be taken is told before', async () => {
    await pages.goTo('stock');
    const cook = pages.action(/^приготовить/i).first();
    await expect(cook).toBeVisible();
    await cook.tap();
    await expect(pages.heading('stock/cooking')).toBeVisible();
    await expect(page).toHaveURL(`${stock.system.webUrl}stock/cooking`);
    await expect.poll(() => pages.chosen(WAREHOUSE), 'the chosen warehouse is remembered').toContain(warehouse.name);
    await pages.choose(WHO, PETR);
    await pages.choose(WAREHOUSE, warehouse.name);
    await pages.choose(PREPARATION, SAUCE);
    await expect(pages.made).toHaveAttribute('inputmode', 'decimal');
    await pages.made.fill('1');
    const oil = await stock.item(OLIVE_OIL);
    await pages.expectNeed(oil, '0.6', '2');
    await pages.made.fill('2');
    await pages.expectNeed(oil, '1.2', '2');
    for (const { name, quantity } of FOR_SAUCE.slice(1)) await pages.expectNeed(await stock.item(name), quantity, quantity);
    await pages.expectNoText(/не хватает/i);
    await keep(page, 'cooking');
  });

  await test.step('2 kg of sauce at 300', async () => {
    await pages.mainButton.tap();
    await pages.waitForBlock([/Соус «Цезарь»/, shownQuantity('2'), shownAverage('300.00')]);
    await pages.waitForBlock([/Масло оливковое/, shownQuantity('1.2', 'l')]);
    await pages.waitForBlock([/Яйцо/, shownQuantity('10', 'piece')]);
    await keep(page, 'cooked');
  });

  await test.step('the stock tells the sauce apart from the goods', async () => {
    await pages.goTo('stock');
    const sauce = await pages.waitForBlock([/Соус «Цезарь»/, /заготовка/i, shownQuantity('2'), shownAverage('300.00'), shownMoney('600')]);
    expect(sauce.text, 'only this line').not.toMatch(/Масло/);
    await pages.waitForBlock([/Масло оливковое/, shownQuantity('0.8', 'l'), shownAverage('250.00', 'l'), shownMoney('200')]);
    const marks = (await pages.text()).match(/заготовка/gi);
    expect(marks, 'nothing else is marked').toHaveLength(1);
    await keep(page, 'stock');
  });

  await test.step('the journal says who has cooked what and what was taken', async () => {
    await pages.goTo('journal');
    const entry = await pages.waitForBlock([new RegExp(warehouse.name), /Пётр Лебедев/, /готов/i, /Соус «Цезарь»/, shownQuantity('2'), shownQuantity('1.2', 'l')]);
    expect(entry.text).not.toMatch(/Анна Волкова|₽|исправить/i);
    await pages.expectNoText(/[a-z]+_[a-z]+|undefined|null|NaN/);
    await keep(page, 'journal');
  });

  expect(pageLine.sent.map(({ path }) => path)).toEqual(['/api/stocktakes', '/api/cookings']);
  const [, cooking] = pageLine.sent;
  const sauce = await kitchen.preparationNamed(SAUCE);
  expect(cooking?.body).toMatchObject({ warehouseId: warehouse.id, preparationId: sauce.id, quantity: '2', recipeId: sauce.recipes[0]?.id });
});

test('what is lacking is marked before anything is sent, and the page advises to record the receipt', async ({ kitchen, page, pageLine, stock }) => {
  const [oil, salt, sauce] = await Promise.all([kitchen.goods('l'), kitchen.goods(), kitchen.preparation()]);
  const recipe = await kitchen.recipe(sauce, '1', [take(oil, '1'), take(salt, '0.1')]);
  // Neither the earlier recipe nor the one of the future has anything to do with today.
  await kitchen.recipe(sauce, '1', [take(oil, '5')], { validFrom: '2019-01-01' });
  await kitchen.recipe(sauce, '1', [take(oil, '7')], { validFrom: '2099-01-01' });
  const [warehouse, full] = [stock.newWarehouse(), stock.newWarehouse()];
  for (const [place, amount] of [[warehouse, '1.5'], [full, '9']] as const) {
    await stock.record('goods_receipt', documentOf(place, [documentLine(oil, amount, '250'), documentLine(salt, '1', '50')], { happenedAt: minutesAgo(5) }));
  }
  const pages = pagesOf(kitchen, page);
  await pages.open('stock/cooking');
  await pages.choose(WHO, ANNA);
  await pages.choose(WAREHOUSE, warehouse.name);
  await pages.choose(PREPARATION, sauce.name);
  await pages.made.fill('2');

  await pages.expectNeed(oil, '2', '1.5');
  const lacking = await pages.waitForBlock([named(oil), /не хватает/i]);
  expect(lacking.text, 'there is enough salt').not.toMatch(named(salt));
  await pages.expectText(/при[её]м/i);
  expect(await pages.text()).toMatch(ADVICE);
  if (await pages.mainButton.isEnabled()) await pages.mainButton.tap();
  expect((await kitchen.rows(warehouse)).has(sauce.id)).toBe(false);

  // As much as there is, and then as much as before in a warehouse that has it.
  await pages.made.fill('1,5');
  await expect.poll(() => pages.text()).not.toMatch(/не хватает/i);
  await pages.made.fill('2');
  await pages.expectText(/не хватает/i);
  await pages.choose(WAREHOUSE, full.name);
  await pages.expectNeed(oil, '2', '9');
  await expect.poll(() => pages.text()).not.toMatch(/не хватает/i);
  await pages.mainButton.tap();
  await expect.poll(async () => (await kitchen.rows(full)).get(sauce.id)).toMatchObject({ quantity: '2', cost: '510' });
  expect(pageLine.sent.at(-1)?.body).toMatchObject({ quantity: '2', warehouseId: full.id, recipeId: recipe.id });
});

test('goods that somebody else has taken meanwhile: the refusal names them, and what was entered stays', async ({ kitchen, page, stock }) => {
  const [oil, sauce] = await Promise.all([kitchen.goods('l'), kitchen.preparation()]);
  const recipe = await kitchen.recipe(sauce, '1', [take(oil, '1')]);
  const warehouse = stock.newWarehouse();
  await stock.record('goods_receipt', documentOf(warehouse, [documentLine(oil, '3', '250')], { happenedAt: minutesAgo(5) }));
  const pages = pagesOf(kitchen, page);
  await pages.open('stock/cooking');
  await pages.choose(WHO, ANNA);
  await pages.choose(WAREHOUSE, warehouse.name);
  await pages.choose(PREPARATION, sauce.name);
  await pages.made.fill('2');
  await pages.expectNeed(oil, '2', '3');
  await kitchen.cook(warehouse, recipe, '1.5');

  if (await pages.mainButton.isEnabled()) await pages.mainButton.tap();

  await pages.expectText(/не хват/i);
  await pages.waitForBlock([named(oil), shownQuantity('2', 'l'), shownQuantity('1.5', 'l')]);
  await pages.expectNoText(/[a-z]+_[a-z]+|сервер не отвечает/i);
  await expect(pages.made).toHaveValue('2');
  expect((await kitchen.rows(warehouse)).get(sauce.id)).toMatchObject({ quantity: '1.5' });
  await pages.made.fill('1,5');
  await pages.mainButton.tap();
  await expect.poll(async () => (await kitchen.rows(warehouse)).get(sauce.id)).toMatchObject({ quantity: '3' });
});

test('a recipe that has changed meanwhile: the page says so and shows what will be taken now', async ({ kitchen, page, pageLine, stock }) => {
  const [oil, sauce] = await Promise.all([kitchen.goods('l'), kitchen.preparation()]);
  const first = await kitchen.recipe(sauce, '1', [take(oil, '1')]);
  const warehouse = stock.newWarehouse();
  await stock.record('goods_receipt', documentOf(warehouse, [documentLine(oil, '9', '250')], { happenedAt: minutesAgo(5) }));
  const pages = pagesOf(kitchen, page);
  await pages.open('stock/cooking');
  await pages.choose(WHO, ANNA);
  await pages.choose(WAREHOUSE, warehouse.name);
  await pages.choose(PREPARATION, sauce.name);
  await pages.made.fill('2');
  await pages.expectNeed(oil, '2', '9');
  // The answer that the page has got stays the same until it has sent the cooking.
  pageLine.answerWith({ '/api/preparations': (await stock.api.ask('/api/preparations')).body });
  const second = await kitchen.recipe(sauce, '1', [take(oil, '1.5')]);
  await pages.mainButton.tap();
  await expect.poll(() => pageLine.sent.length).toBe(1);
  expect(pageLine.sent[0]?.body, 'the recipe that the person has seen').toMatchObject({ recipeId: first.id });
  await pages.expectText(/рецептур[а-яё]*[^.]{0,60}(измени|нов|друг)|(измени|нов|друг)[^.]{0,60}рецептур/i);
  expect((await kitchen.rows(warehouse)).has(sauce.id), 'nothing is cooked by a recipe that nobody has looked at').toBe(false);

  pageLine.forgetAnswers();
  await pages.expectNeed(oil, '3', '9');
  await expect(pages.made).toHaveValue('2');
  await pages.mainButton.tap();
  await expect.poll(async () => (await kitchen.rows(warehouse)).get(sauce.id)).toMatchObject({ quantity: '2', cost: '750' });
  expect(pageLine.sent.at(-1)?.body).toMatchObject({ recipeId: second.id });
});

test('a preparation is not bought: the form of a receipt offers goods only, and an opening balance offers both', async ({ kitchen, page }) => {
  const pages = pagesOf(kitchen, page);
  await pages.open('stock/receipt');
  const bought = await pages.offered(ITEM);
  expect(bought).toMatch(/Масло оливковое/);
  expect(bought).not.toMatch(/Соус «Цезарь»|Чесночное масло|Заправка для салата/);
  await pages.open('stock/opening');
  const counted = await pages.offered(ITEM);
  expect(counted).toMatch(/Масло оливковое/);
  expect(counted).toMatch(/Соус «Цезарь»/);
  await pages.open('stock/cooking');
  const made = await pages.offered(PREPARATION);
  expect(made).toMatch(/Соус «Цезарь»/);
  expect(made, 'nobody cooks olive oil').not.toMatch(/Масло оливковое/);
});

test('a preparation without a recipe: the page says so and leads to the recipes', async ({ kitchen, page, pageLine }) => {
  const [oil, sauce] = await Promise.all([kitchen.goods(), kitchen.preparation()]);
  await kitchen.recipe(sauce, '1', [take(oil, '1')], { validFrom: '2099-01-01' });
  const pages = pagesOf(kitchen, page);
  await pages.open('stock/cooking');
  await pages.choose(PREPARATION, sauce.name);

  await pages.expectText(/нет рецептуры|рецептур[а-яё]* (ещё |пока )?нет|без рецептуры/i);
  const link = pages.action(/рецептур/i).first();
  await link.tap();
  await expect(page).toHaveURL(/\/recipes(\/new)?$/);
  expect(pageLine.sent).toEqual([]);
});

test('a new recipe begins with the one in force, and the list shows this one, the earlier and the future one', async ({ kitchen, page, pageLine, stock }) => {
  const [oil, eggs, salt] = await Promise.all([kitchen.goods('l'), kitchen.goods('piece'), kitchen.goods()]);
  const [sauce, inner, bare] = await Promise.all([kitchen.preparation(), kitchen.preparation('l'), kitchen.preparation()]);
  const today = await kitchen.api.today();
  await kitchen.recipe(sauce, '2', [take(oil, '1.2'), take(eggs, '10')], { validFrom: '2026-01-15' });
  await kitchen.recipe(sauce, '7', [take(oil, '7.7')], { validFrom: dayAfter(today, 40) });
  const pages = pagesOf(kitchen, page);
  await pages.open('recipes');
  await pages.waitForBlock([named(bare), /нет|без/i]);
  await pages.waitForBlock([named(sauce), named(oil), shownQuantity('1.2', 'l'), named(eggs), shownQuantity('10', 'piece'), shownQuantity('2'), shownDay('2026-01-15'), /Анна Волкова/]);
  await keep(page, 'recipes');

  await test.step('only the difference has to be entered', async () => {
    await pages.signIn(OLGA);
    await pages.action(/нов[а-яё]+ рецептур/i).first().tap();
    await expect(pages.heading('recipes/new')).toBeVisible();
    await pages.choose(WHO, OLGA);
    await pages.choose(PREPARATION, sauce.name);
    await expect(pages.output).toHaveValue('2');
    await expect(pages.validFrom, 'today at first').toHaveValue(today);
    const begun = await pages.enteredIngredients();
    expect(begun).toHaveLength(2);
    expect(begun.join('; ')).toMatch(new RegExp(`${oil.name}[^;]* 1.2(;|$)`));
    expect(begun.join('; ')).toMatch(new RegExp(`${eggs.name}[^;]* 10(;|$)`));
    const place = (await pages.chosen(INGREDIENT, 0)).includes(oil.name) ? 0 : 1;
    await pages.taken(place).fill('1,25');
    await pages.addIngredient();
    await pages.fillIngredient(salt, '0.05', 2);
    await pages.addIngredient();
    await pages.fillIngredient(inner, '0,1', 3);
    await pages.removeIngredient(1 - place);
    await keep(page, 'new recipe');
    await pages.mainButton.tap();
    await expect.poll(async () => (await kitchen.preparationNamed(sauce.name)).recipes).toHaveLength(3);
  });

  const [, recorded] = (await kitchen.preparationNamed(sauce.name)).recipes;
  expect(recorded).toMatchObject({ validFrom: today, output: '2', userName: OLGA });
  expect(recorded?.ingredients.map(({ name, quantity }) => `${name} ${quantity}`).toSorted()).toEqual(
    [`${oil.name} 1.25`, `${salt.name} 0.05`, `${inner.name} 0.1`].toSorted(),
  );
  expect(pageLine.sent).toHaveLength(1);

  await test.step('the list', async () => {
    await pages.goTo('recipes');
    const current = await pages.waitForBlock([named(sauce), named(oil), shownQuantity('1.25', 'l'), named(inner), shownDay(today), /Ольга Соколова/]);
    expect(current.text, 'the earlier and the future one are out of the way').not.toMatch(shownQuantity('7.7', 'l'));
    await pages.reveal(/7,7 л/);
    await pages.reveal(/1,2 л/);
    await pages.waitForBlock([shownQuantity('7.7', 'l'), shownDay(dayAfter(today, 40))]);
    await pages.waitForBlock([shownQuantity('1.2', 'l'), shownQuantity('10', 'piece'), shownDay('2026-01-15')]);
    await keep(page, 'all recipes');
  });

  await test.step('the journal', async () => {
    await pages.goTo('journal');
    const entry = await pages.waitForBlock([/рецептур/i, /Ольга Соколова/, named(sauce), named(salt), shownQuantity('0.05'), shownDay(today)]);
    expect(entry.text).not.toMatch(/₽|undefined|Invalid|исправить/i);
  });
  expect((await stock.api.stockItems()).length).toBeGreaterThan(0);
});

test('a recipe that would contain itself is refused in words, and everything that was entered stays', async ({ kitchen, page }) => {
  const [oil, sauce, dressing] = await Promise.all([kitchen.goods(), kitchen.preparation(), kitchen.preparation()]);
  await kitchen.recipe(dressing, '1', [take(sauce, '1')]);
  const pages = pagesOf(kitchen, page);
  await pages.open('recipes/new');
  await pages.choose(WHO, ANNA);
  await pages.choose(PREPARATION, sauce.name);
  await pages.output.fill('1');
  await pages.fillIngredient(dressing, '0,5');

  await pages.mainButton.tap();

  await pages.expectText(/сам[ауо]? (себя|себе|из себя|в себя)|по кругу|саму себя/i);
  await pages.expectNoText(/[a-z]+_[a-z]+|сервер не отвечает/i);
  await expect(pages.taken()).toHaveValue('0,5');
  expect((await kitchen.preparationNamed(sauce.name)).recipes).toEqual([]);
  await pages.fillIngredient(oil, '0,5');
  await pages.mainButton.tap();
  await expect.poll(async () => (await kitchen.preparationNamed(sauce.name)).recipes).toHaveLength(1);
});

interface Received {
  readonly warehouse: Named;
  readonly oil: Named;
  readonly sauce: Named;
  readonly receiptId: string;
  readonly cookingId: string;
}

/** 2 l at 240 and 2 l at 260 are 250 a litre, and a kilogram of sauce is made of a litre. */
async function receiveAndCook(kitchen: Kitchen): Promise<Received> {
  const { stock } = kitchen;
  const [oil, salt, sauce] = await Promise.all([kitchen.goods('l'), kitchen.goods(), kitchen.preparation()]);
  const recipe = await kitchen.recipe(sauce, '1', [take(oil, '1')]);
  const warehouse = stock.newWarehouse();
  await stock.record('stocktake', documentOf(warehouse, [documentLine(oil, '2', '240')], { happenedAt: minutesAgo(30) }));
  const receipt = documentOf(warehouse, [documentLine(salt, '1', '50.5'), documentLine(oil, '2', '260')], { happenedAt: minutesAgo(20) });
  await stock.record('goods_receipt', receipt);
  const cooking = cookingOf(warehouse, recipe, '2', { happenedAt: minutesAgo(10) });
  expect((await kitchen.api.sendCooking(cooking, await stock.user())).status).toBe(201);
  return { warehouse, oil, sauce, receiptId: receipt.id, cookingId: cooking.id };
}

test('a wrong price is corrected from the journal, and the page tells the averages before and after, of the sauce too', async ({ kitchen, page, pageLine }) => {
  const { warehouse, oil, sauce, receiptId, cookingId } = await receiveAndCook(kitchen);
  const pages = pagesOf(kitchen, page);
  await pages.open('journal');
  const link = pages.correctionLink(receiptId);
  await expect(link).toBeVisible();
  await expect(link).toHaveText(/исправить цену/i);
  await expect(pages.correctionLink(cookingId), 'nobody has written a price there').toHaveCount(0);
  await pages.signIn(OLGA);
  await link.tap();

  await expect(pages.correctionHeading).toBeVisible();
  await pages.expectText(new RegExp(warehouse.name));
  await pages.choose(WHO, OLGA);
  await pages.waitForBlock([named(oil), shownQuantity('2', 'l')]);
  await expect(pages.price(0)).toHaveValue(/^50[,.]50?$/);
  await expect(pages.price(1)).toHaveValue(/^260$/);
  await expect(pages.price(1)).toHaveAttribute('inputmode', 'decimal');
  await pages.price(1).fill('280,5');
  await keep(page, 'correction');
  await pages.mainButton.tap();

  // 4 l for 1041 are 260.25 a litre.
  await pages.waitForBlock([named(oil), shownAverage('250.00', 'l'), shownAverage('260.25', 'l')]);
  await pages.waitForBlock([named(sauce), shownAverage('250.00'), shownAverage('260.25')]);
  await keep(page, 'corrected');
  expect((await kitchen.rows(warehouse)).get(sauce.id)).toMatchObject({ quantity: '2', cost: '520.5' });
  const [sent] = pageLine.sent;
  expect(sent).toMatchObject({ path: `/api/goods-receipts/${receiptId}/corrections`, body: { version: 1 } });

  await pages.goTo('journal');
  const entry = await pages.waitForBlock([/исправ/i, /Ольга Соколова/, named(oil), /280,50 ₽/, /260 ₽/]);
  expect(entry.text, 'only the line that has changed').not.toMatch(/50,50 ₽/);
  await keep(page, 'journal');
  await pages.correctionLink(receiptId).tap();
  await expect(pages.price(1), 'the price of today').toHaveValue(/^280[,.]50?$/);
});

test('an opening balance is corrected at its own address', async ({ kitchen, page, pageLine, stock }) => {
  const oil = await kitchen.goods();
  const warehouse = stock.newWarehouse();
  const opening = documentOf(warehouse, [documentLine(oil, '2', '240')]);
  await stock.record('stocktake', opening);
  const pages = pagesOf(kitchen, page);
  await pages.openCorrection(opening.id);
  await pages.choose(WHO, ANNA);
  await pages.price().fill('250');
  await pages.mainButton.tap();

  await pages.waitForBlock([named(oil), shownAverage('240.00'), shownAverage('250.00')]);
  expect(pageLine.sent.map(({ path }) => path)).toEqual([`/api/stocktakes/${opening.id}/corrections`]);
});

test('the navigation has names that can be read on a phone, and marks where a person is', async ({ kitchen, page }) => {
  const pages = pagesOf(kitchen, page);
  await pages.open('recipes');
  // The sign of the system may stand beside the name of the product.
  const navigation = page.getByRole('banner');
  const names = await navigation.getByRole('link').evaluateAll((links) => links.map((one) => one.getAttribute('aria-label') ?? one.textContent?.trim()));
  const readable = ['Склад', 'Рецептуры', 'Журнал', 'Смены'];
  // Later tickets add names, so the list need not be complete.
  expect(names).toEqual(expect.arrayContaining([...readable, 'Состояние системы']));
  for (const name of readable) {
    const link = navigation.getByRole('link', { name, exact: true });
    const width = await link.getByText(name, { exact: true }).or(link).last().evaluate((element) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      return range.getBoundingClientRect().width;
    });
    expect(width, `«${name}» is written out`).toBeGreaterThan(30);
    await expect(link).toBeInViewport({ ratio: 1 });
  }
  for (const link of await navigation.getByRole('link').all()) {
    const box = await link.boundingBox();
    expect(box?.width).toBeGreaterThanOrEqual(44);
    expect(box?.height).toBeGreaterThanOrEqual(44);
  }
  await expect(navigation.getByRole('link', { name: HEADINGS.recipes, exact: true })).toHaveAttribute('aria-current', /page|true/);
});
