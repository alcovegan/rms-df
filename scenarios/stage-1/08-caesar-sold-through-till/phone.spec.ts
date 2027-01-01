import type { Page } from '@playwright/test';

import { ADVICE, PAGE_UPDATE_TIMEOUT_MS } from '../../support/status-page.js';
import { take } from '../../support/kitchen-api.js';
import { INGREDIENT, named, PREPARATION } from '../../support/kitchen-pages.js';
import { FOR_SAUCE, SAUCE } from '../../support/kitchen-system.js';
import { expectNotReloaded, markAsLoadedOnce } from '../../support/open-page.js';
import { PHONE_WIDTH } from '../../support/readability.js';
import { CALCULATING, DISH_OR_PREPARATION, onlyShift, PARTIAL, SalesPages, shownBelowZero, shownCost, shownFoodCost, shownOwnCost, shownSum, UNMATCHED } from '../../support/sales-pages.js';
import { CAESAR, expect, type Shop, test, type Trade, type TradeDish } from '../../support/sales-system.js';
import { wholeNumber } from '../../support/shifts-page.js';
import { HEADINGS, shownAverage, shownQuantity, WAREHOUSE, WHO } from '../../support/stock-pages.js';
import { ANNA, CHICKEN, OLGA, PETR } from '../../support/stock-system.js';

/** A manager and an owner with a phone. Everything here goes through the real till, server and database. */
test.describe.configure({ mode: 'default', timeout: 120_000 });
test.use({ viewport: { width: PHONE_WIDTH, height: 740 }, isMobile: true, hasTouch: true });

/** The page asks every few seconds, RMS asks the till every second and calculates right after. */
const TILL_TO_PAGE_TIMEOUT_MS = PAGE_UPDATE_TIMEOUT_MS + 10_000;
const NOT_FOR_PEOPLE = /[a-z]+_[a-z]+|undefined|null|NaN|Invalid/;

function pagesOf(trade: Trade, page: Page): SalesPages {
  return new SalesPages(page, trade.stock.system.webUrl);
}

async function keep(page: Page, name: string): Promise<void> {
  await test.info().attach(name, { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });
}

async function chooseWarehouse(pages: SalesPages, shop: Shop): Promise<void> {
  await pages.open('stock');
  await pages.choose(WAREHOUSE, shop.warehouse.name);
}

test('S3: S1 and S2 on the phone, ten portions at the till, and the open page shows revenue, cost and food cost by itself', async ({ page, shop, stock, trade }) => {
  const pages = pagesOf(trade, page);
  await chooseWarehouse(pages, shop);

  await test.step('S1: 5 kg at 340 are counted and 9.5 kg at 360 arrive', async () => {
    await pages.startDocument('stock/opening');
    await pages.choose(WHO, ANNA);
    await pages.fillLine({ item: CHICKEN, quantity: '5', price: '340' });
    for (const [index, { name, quantity, price }] of FOR_SAUCE.entries()) {
      await pages.addLine();
      await pages.fillLine({ item: name, quantity, price }, index + 1);
    }
    await pages.mainButton.tap();
    await expect.poll(() => stock.api.stock(shop.warehouse)).toHaveLength(FOR_SAUCE.length + 1);
    await pages.goTo('stock');
    await pages.startDocument('stock/receipt');
    await pages.choose(WHO, ANNA);
    await pages.fillLine({ item: CHICKEN, quantity: '9,5', price: '360' });
    await pages.mainButton.tap();
    await pages.expectText(shownAverage('353.10'));
  });

  await test.step('S2: 2 kg of sauce', async () => {
    await pages.goTo('stock');
    await pages.action(/^приготовить/i).first().tap();
    await pages.choose(WHO, PETR);
    await pages.choose(WAREHOUSE, shop.warehouse.name);
    await pages.choose(PREPARATION, SAUCE);
    await pages.made.fill('2');
    await pages.mainButton.tap();
    await pages.waitForBlock([/Соус «Цезарь»/, shownQuantity('2'), shownAverage('300.00')]);
  });

  const caesar: TradeDish = { id: '', ...CAESAR, price: '450' };
  // The till sells right now, a moment after the sauce was made.
  const shift = shop.shift([{ ...shop.receipt(0, shop.line(caesar, '10')), closedAt: shop.local(-3) }], { closedAt: shop.local(-4) });
  await pages.openShifts();
  await markAsLoadedOnce(page);
  await stock.till.putShifts(shift);

  await test.step('«Смены» fills in by itself', async () => {
    const row = await pages.waitForBlock([onlyShift(shift.number), shownSum('4500'), /себестоимость/i, shownCost('619.66'), /фудкост/i, shownFoodCost('13.8')], TILL_TO_PAGE_TIMEOUT_MS);
    expect(row.text).not.toMatch(PARTIAL);
    await expectNotReloaded(page);
    await keep(page, 'shifts');
  });

  await test.step('the shift opens and tells everything about itself', async () => {
    const { id } = await trade.api.waitForCosts(shift.number);
    await pages.shiftLink(id).tap();
    await expect(pages.shiftHeading(shift.number)).toBeVisible();
    await expect(page).toHaveURL(`${stock.system.webUrl}shifts/${id}`);
    await pages.expectText(shownCost('619.66'));
    expect(await pages.text()).toMatch(/выручка/i);
    await pages.waitForBlock([/Салат «Цезарь»/, wholeNumber(10), shownSum('4500'), shownOwnCost('619.66'), shownFoodCost('13.8')]);
    await pages.waitForBlock([/Списано со склада/, shownQuantity('1.5'), shownQuantity('0.3')]);
    await pages.waitForBlock([/Куриное филе/, shownQuantity('1.5'), shownOwnCost('529.66')]);
    await pages.waitForBlock([/Соус «Цезарь»/, shownQuantity('0.3'), shownOwnCost('90')]);
    const text = await pages.text();
    expect(text).toMatch(/1 чек(?![а-яё])/);
    expect(text, 'nothing was corrected').not.toMatch(/исправил/i);
    expect(text).not.toMatch(UNMATCHED);
    expect(text).not.toMatch(NOT_FOR_PEOPLE);
    await keep(page, 'the shift');
  });

  await test.step('what is left stands on «Склад»', async () => {
    await pages.goTo('stock');
    await pages.waitForBlock([/Куриное филе/, shownQuantity('13'), shownAverage('353.10'), shownSum('4590.34')]);
    await pages.waitForBlock([/Соус «Цезарь»/, shownQuantity('1.7'), shownAverage('300.00'), shownSum('510')]);
    await pages.expectNoText(/ниже нуля|больше, чем/i);
  });
});

test('S26: a stock below zero is marked with the reason and an advice, and the receipt on the phone takes the mark away', async ({ page, shop, trade }) => {
  const [chicken, salt] = [await shop.goods(), await shop.goods()];
  const [everything, caesar] = [await shop.dish([take(chicken, '14.5')]), await shop.dish([take(chicken, '0.15')])];
  await shop.open([[chicken, '14.5', '353.1'], [salt, '3', '20']], 200);
  await shop.sell(shop.shift([shop.receipt(120, shop.line(everything, '1')), shop.receipt(60, shop.line(caesar, '1'))]));
  const pages = pagesOf(trade, page);
  await chooseWarehouse(pages, shop);

  // Exactly 52.965, and half a kopeck goes away from zero.
  await pages.waitForBlock([named(chicken), shownBelowZero('0.15'), shownAverage('353.10'), /[-−–] ?52,97 ₽/]);
  const text = await pages.text();
  expect(text, 'the reason').toMatch(/прода[а-яё]+ больше/i);
  expect(text, 'what to do').toMatch(/при[её]мк/i);
  expect(text).toMatch(ADVICE);
  await keep(page, 'below zero');
  const calm = await pages.waitForBlock([named(salt), shownQuantity('3')]);
  expect(calm.text, 'the salt is all right').not.toMatch(/ниже нуля|не хватает|больше/i);

  await pages.startDocument('stock/receipt');
  await pages.choose(WHO, ANNA);
  await pages.fillLine({ item: chicken.name, quantity: '10', price: '360' });
  await pages.mainButton.tap();
  await pages.waitForBlock([shownQuantity('9.85'), shownAverage('360.00')]);
  expect(await pages.text(), '«было −0,15 кг, стало 9,85 кг»').toMatch(/было[^\d]{0,20}[-−–] ?0,15 кг[^\d]{0,40}стало[^\d]{0,20}9,85 кг/i);
  await pages.goTo('stock');
  await pages.waitForBlock([named(chicken), shownQuantity('9.85'), shownAverage('360.00'), shownSum('3546')]);
  await pages.expectNoText(/прода[а-яё]+ больше/i);
});

test('a dish without a recipe gets one on the phone, and the shift that has sold it gets its cost', async ({ page, pageLine, shop, trade }) => {
  const [chicken, sauce] = [await shop.goods(), await shop.preparation()];
  const dish = shop.bareDish({ price: '450' });
  await shop.open([[chicken, '10', '340'], [sauce, '2', '300']], 200);
  const sold = await shop.sell(shop.shift([shop.receipt(60, shop.line(dish, '10'))]));
  const pages = pagesOf(trade, page);
  // Before the first page: another person loads it again, and this one must not be.
  await pages.signIn(OLGA);

  await test.step('the shift says what is missing and what to do', async () => {
    await pages.openShift(sold.id);
    const row = await pages.waitForBlock([named(dish), wholeNumber(10), shownSum('4500'), /рецептур/i]);
    expect(row.text).toMatch(ADVICE);
    expect(row.text).not.toMatch(UNMATCHED);
    expect(await pages.text(), 'unknown is no zero').not.toMatch(/(?<![\d,])0(,0+)? ?(₽|%)/);
    await markAsLoadedOnce(page);
  });

  await test.step('«Рецептуры» shows the dish above the preparations, with its price and without a recipe', async () => {
    await pages.goTo('recipes');
    await pages.expectAlone([named(dish), shownSum('450'), /нет рецептуры/i], [named(sauce)]);
    const topOf = async (name: string) => (await page.getByRole('heading', { name, level: 2, exact: true }).boundingBox())?.y ?? -1;
    const places = [await topOf('Блюда'), (await pages.waitForBlock([named(dish)])).top, await topOf('Заготовки'), (await pages.waitForBlock([named(sauce)])).top];
    expect(places, 'two sections with their headings').not.toContain(-1);
    expect(places).toEqual(places.toSorted((one, other) => one - other));
  });

  await test.step('the form offers dishes and preparations, and no dish among the ingredients', async () => {
    await pages.action(/новая рецептура/i).first().tap();
    await expect(pages.heading('recipes/new')).toBeVisible();
    const offered = await pages.offered(DISH_OR_PREPARATION);
    for (const one of [dish, sauce]) expect(offered).toMatch(named(one));
    expect(offered, 'goods are bought').not.toMatch(named(chicken));
    const ingredients = await pages.offered(INGREDIENT);
    for (const one of [chicken, sauce]) expect(ingredients).toMatch(named(one));
    expect(ingredients).not.toMatch(named(dish));

    await pages.choose(WHO, OLGA);
    await pages.choose(DISH_OR_PREPARATION, dish.name);
    await expect(pages.portions, 'one portion at first').toHaveValue('1');
    await expect(pages.output, 'a dish has no kilograms').toHaveCount(0);
    await pages.fillIngredient(chicken, '0,15');
    await pages.addIngredient();
    await pages.fillIngredient(sauce, '0,03', 1);
    // In force since the day of the shift.
    await pages.validFrom.fill(sold.accountingDay ?? '');
    await keep(page, 'a recipe of a dish');
    await pages.mainButton.tap();
    await pages.waitForBlock([/записан/i, named(dish)]);
    expect(pageLine.sent.at(-1)).toMatchObject({ path: '/api/recipes', body: { dishId: dish.id, output: '1', validFrom: sold.accountingDay } });
    expect(pageLine.sent.at(-1)?.body).not.toHaveProperty('preparationId');
  });

  await test.step('the recipe in force for a portion stands by the dish', async () => {
    await pages.goTo('recipes');
    const card = await pages.waitForBlock([named(dish), shownSum('450'), named(chicken), shownQuantity('0.15'), named(sauce), shownQuantity('0.03')]);
    expect(card.text).not.toMatch(/нет рецептуры/i);
  });

  await test.step('the shift has its cost, without loading the page again', async () => {
    // 10 x (0.15 x 340 + 0.03 x 300)
    await page.getByRole('link', { name: 'Смены', exact: true }).tap();
    await pages.waitForBlock([onlyShift(sold.number), shownCost('600'), shownFoodCost('13.3')], TILL_TO_PAGE_TIMEOUT_MS);
    await expectNotReloaded(page);
  });

  await test.step('the journal tells for how many portions the recipe is', async () => {
    await pages.goTo('journal');
    const entry = await pages.waitForBlock([/рецептур/i, named(dish), new RegExp(OLGA), named(chicken), shownQuantity('0.15')]);
    expect(entry.text).toMatch(/порци/i);
    expect(entry.text).not.toMatch(NOT_FOR_PEOPLE);
    await keep(page, 'the journal');
  });
});

test('S57: the open shift shows the new sum and the earlier version, and the journal says that the till has corrected it', async ({ page, shop, trade }) => {
  const oil = await shop.goods();
  const dish = await shop.dish([take(oil, '1')], { price: '1000' });
  await shop.open([[oil, '100', '100']], 200);
  const [other, wrong] = [shop.receipt(90, shop.line(dish, '83.5')), shop.receipt(60, shop.line(dish, '1'))];
  const shift = shop.shift([other, wrong]);
  const before = await shop.sell(shift);
  const pages = pagesOf(trade, page);
  await pages.openShift(before.id);
  await pages.expectText(shownSum('84500'));
  await pages.expectNoText(/исправил/i);
  await markAsLoadedOnce(page);

  await shop.put({ ...shift, receipts: [other, { ...wrong, lines: [shop.line(dish, '1', '600')] }] });

  await pages.expectText(/исправил/i, TILL_TO_PAGE_TIMEOUT_MS);
  await pages.expectText(shownSum('84100'));
  const earlier = await pages.waitForBlock([/касса исправила смену/i, shownSum('84500')]);
  expect(earlier.text, 'when').toMatch(/\d{1,2}:\d{2}/);
  await expectNotReloaded(page);
  await keep(page, 'a corrected shift');

  await pages.goTo('journal');
  const entry = await pages.waitForBlock([/исправ/i, /касса/i, wholeNumber(shift.number), shownSum('84100'), shownSum('84500')]);
  expect(entry.text, 'no person has done it').not.toMatch(new RegExp([ANNA, PETR, OLGA].join('|')));
  expect(entry.text).not.toMatch(NOT_FOR_PEOPLE);
  await keep(page, 'the journal');
});

/** One sentence that names everything that the till may have changed without changing a sum. */
function saysWhatElseHasChanged(text: string): boolean {
  return text.split(/[.!?]/).some((sentence) => [/блюд/i, /врем/i, /точк/i].every((word) => word.test(sentence)));
}

test('a correction that leaves the sum and the number of receipts as they were says what the till may have changed', async ({ page, shop, trade }) => {
  const oil = await shop.goods();
  const [wrong, right] = [await shop.dish([take(oil, '1')]), await shop.dish([take(oil, '2')])];
  await shop.open([[oil, '100', '100']], 200);
  const paid = shop.receipt(60, shop.line(wrong, '1'));
  const shift = shop.shift([paid]);
  const { id } = await shop.sell(shift);
  await shop.put({ ...shift, receipts: [{ ...paid, lines: [shop.line(right, '1')] }] });
  await expect.poll(async () => (await trade.api.waitForCosts(shift.number)).versions.length, { timeout: TILL_TO_PAGE_TIMEOUT_MS }).toBe(2);

  const pages = pagesOf(trade, page);
  await pages.openShift(id);
  const earlier = await pages.waitForBlock([/касса исправила смену/i, shownSum('450')]);
  expect(saysWhatElseHasChanged(earlier.text), earlier.text).toBe(true);
  await keep(page, 'the shift with the same sum');

  await pages.goTo('journal');
  const entry = await pages.waitForBlock([/исправ/i, /касса/i, wholeNumber(shift.number)]);
  expect(saysWhatElseHasChanged(entry.text), entry.text).toBe(true);
  await keep(page, 'the journal with the same sum');
});

test('an unmatched dish is marked, and the food cost says that it is not complete', async ({ page, shop, trade }) => {
  const oil = await shop.goods();
  const dish = await shop.dish([take(oil, '1')]);
  await shop.open([[oil, '100', '100']], 200);
  const stranger: TradeDish = { id: '', code: `чужое-${dish.code}`, name: 'Борщ из кассы', price: '380' };
  const sold = await shop.sell(shop.shift([shop.receipt(60, shop.line(dish, '1'), shop.line(stranger, '2'))]));
  const pages = pagesOf(trade, page);

  await pages.openShifts();
  // 100 of 1210, and 760 of them have no cost.
  await pages.waitForBlock([onlyShift(sold.number), shownSum('1210'), shownCost('100'), shownFoodCost('8.3'), PARTIAL, shownSum('760')]);
  await keep(page, 'an incomplete food cost');

  await pages.shiftLink(sold.id).tap();
  await expect(pages.shiftHeading(sold.number)).toBeVisible();
  const row = await pages.waitForBlock([/Борщ из кассы/, wholeNumber(2), shownSum('760'), UNMATCHED]);
  expect(row.text).not.toMatch(named(dish));
  expect(row.text, 'no cost of nothing').not.toMatch(/%|(?<![\d,])0(,0+)? ?₽/);
  const known = await pages.waitForBlock([named(dish), shownSum('450'), shownOwnCost('100'), shownFoodCost('22.2')]);
  expect(known.text).not.toMatch(UNMATCHED);
  await pages.expectText(PARTIAL);
  await pages.expectNoText(CALCULATING);
  await expect(page.getByRole('link', { name: HEADINGS.stock, exact: true }), 'the navigation stays').toBeVisible();
});
