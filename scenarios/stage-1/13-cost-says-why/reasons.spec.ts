import type { Page } from '@playwright/test';

import type { Block } from '../../support/app-page.js';
import { take } from '../../support/kitchen-api.js';
import { EMPTY_SHIFT, FULL, FULL_SHIFT, FULL_SHIFT_ID, OPEN_SHIFT_ID, UNKNOWN_COST_SHIFT } from '../../support/prepared-sales.js';
import { measureWidth, PHONE_WIDTH } from '../../support/readability.js';
import { PARTIAL, SalesPages, shownSum } from '../../support/sales-pages.js';
import { expect, test } from '../../support/sales-system.js';
import type { StockSystem } from '../../support/stock-system.js';

/** «Себестоимость: Неизвестна» alone tells a person nothing. The reason stands right below, with names. */
test.describe.configure({ mode: 'default', timeout: 60_000 });

const UNKNOWN = /неизвестна/i;
const ANY_REASON = /не было|нет рецептур|не знает|не посчитан/i;
const NOT_FOR_PEOPLE = /[a-z]+_[a-z]+|undefined|null|NaN|\[object/;
const WINDOWS = [PHONE_WIDTH, 1440] as const;

type Dish = (typeof UNKNOWN_COST_SHIFT.dishes)[number] & { readonly missing?: readonly { readonly stockItemId: string; readonly name: string }[] };

function soldDish(number: number, dishName: string, problem: Dish['problem'], ...missing: readonly string[]): Dish {
  return {
    dishCode: `000${number}`,
    dishName,
    dish: null,
    quantity: '1',
    sum: '450',
    cost: null,
    foodCost: null,
    problem,
    missing: missing.map((name, index) => ({ stockItemId: `01990000-0000-7000-8000-00000000090${index}`, name })),
  };
}

function pagesOf(stock: StockSystem, page: Page): SalesPages {
  return new SalesPages(page, stock.system.webUrl);
}

/** The part of the page with the revenue and the cost, without the dishes below. */
function summaryOf(pages: SalesPages): Promise<Block> {
  return pages.waitForBlock([/выручка/i, shownSum('4500'), /себестоимость/i, UNKNOWN]);
}

const REASONS: Readonly<Record<string, { readonly dishes: readonly Dish[]; readonly words: readonly RegExp[]; readonly strangers?: RegExp }>> = {
  'a product that was not on the stock': {
    dishes: [soldDish(1, 'Салат «Цезарь»', 'no_price_yet', 'Соус «Цезарь»')],
    words: [/на складе/i, /не было/i, /Соус «Цезарь»/],
  },
  'the same product missing in two dishes is named once': {
    dishes: [soldDish(1, 'Салат «Цезарь»', 'no_price_yet', 'Соус «Цезарь»'), soldDish(2, 'Ролл', 'no_price_yet', 'Лаваш', 'Соус «Цезарь»')],
    words: [/на складе/i, /не было/i, /Лаваш/, /^(?:(?!Соус «Цезарь»)[^])*Соус «Цезарь»(?:(?!Соус «Цезарь»)[^])*$/],
  },
  'many products': {
    dishes: [soldDish(1, 'Солянка', 'no_price_yet', 'Бекон', 'Говядина', 'Каперсы', 'Лимон', 'Маслины')],
    words: [/не было/i, /Бекон/, /Говядина/, /и ещё 3(?!\d)/i],
    strangers: /Каперсы|Лимон|Маслины/,
  },
  'a dish without a recipe': { dishes: [soldDish(1, 'Паста карбонара', 'no_recipe')], words: [/нет рецептуры/i, /Паста карбонара/] },
  'a dish that RMS does not know': { dishes: [soldDish(1, 'Борщ', 'unmatched')], words: [/RMS не знает блюдо/i, /Борщ/] },
  'two dishes that RMS does not know': { dishes: [soldDish(1, 'Борщ', 'unmatched'), soldDish(2, 'Чай', 'unmatched')], words: [/RMS не знает блюда/i, /Борщ/, /Чай/] },
  'a till of nobody knows where': { dishes: [soldDish(1, 'Чизкейк', 'no_warehouse')], words: [/не знает.*склад/i], strangers: /Чизкейк/ },
  'several reasons': {
    dishes: [soldDish(1, 'Борщ', 'unmatched'), soldDish(2, 'Паста карбонара', 'no_recipe'), soldDish(3, 'Чай', 'unmatched')],
    words: [/не посчитаны 3 блюда/i, /ниже/i],
  },
  'five dishes and several reasons': {
    dishes: [...[1, 2, 3, 4].map((number) => soldDish(number, `Блюдо ${'абвг'[number - 1]}`, 'unmatched')), soldDish(5, 'Паста карбонара', 'no_recipe')],
    words: [/не посчитан[оы] 5 блюд(?![а-яё])/i, /ниже/i],
  },
};

for (const width of WINDOWS) {
  test.describe(`a window of ${width} px`, () => {
    test.use({ viewport: { width, height: 900 } });

    for (const [name, { dishes, words, strangers }] of Object.entries(REASONS)) {
      test(`the reason stands where the cost is not known: ${name}`, async ({ page, pageLine, stock }) => {
        pageLine.answerWith({ ...FULL, [`/api/shifts/${OPEN_SHIFT_ID}`]: { ...UNKNOWN_COST_SHIFT, dishes } });
        const pages = pagesOf(stock, page);
        await pages.openShift(OPEN_SHIFT_ID);

        const { text } = await summaryOf(pages);

        for (const word of words) expect.soft(text).toMatch(word);
        if (strangers) expect.soft(text).not.toMatch(strangers);
        expect.soft(await pages.text()).not.toMatch(NOT_FOR_PEOPLE);
        const { viewportWidth, contentWidth, cutTexts } = await measureWidth(page);
        expect.soft(contentWidth).toBeLessThanOrEqual(viewportWidth);
        expect.soft(cutTexts).toEqual([]);
        await test.info().attach(name, { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });
      });
    }
  });
}

test('a server that does not name the products, and a shift without sales: no empty names and no made up reason', async ({ page, pageLine, stock }) => {
  const pages = pagesOf(stock, page);
  pageLine.answerWith({ ...FULL, [`/api/shifts/${OPEN_SHIFT_ID}`]: UNKNOWN_COST_SHIFT });
  await pages.openShift(OPEN_SHIFT_ID);
  expect((await summaryOf(pages)).text).not.toMatch(/:\s*$|: *,/);
  await pages.expectText(/остат/i);
  await pages.expectNoText(NOT_FOR_PEOPLE);

  pageLine.answerWith({ ...FULL, [`/api/shifts/${OPEN_SHIFT_ID}`]: EMPTY_SHIFT });
  await pages.openShift(OPEN_SHIFT_ID);
  await pages.expectText(/продаж/i);
  await pages.expectNoText(ANY_REASON);
});

test('an incomplete food cost says why too', async ({ page, pageLine, stock }) => {
  const [known] = FULL_SHIFT.dishes;
  if (!known) throw new Error('The shift has dishes');
  const answerWith = (...dishes: readonly Dish[]) => pageLine.answerWith({ ...FULL, [`/api/shifts/${FULL_SHIFT_ID}`]: { ...FULL_SHIFT, dishes: [known, ...dishes] } });
  const pages = pagesOf(stock, page);

  answerWith(soldDish(1, 'Паста карбонара', 'no_recipe'));
  await pages.openShift(FULL_SHIFT_ID);
  await pages.waitForBlock([PARTIAL, shownSum('39500.50'), /нет рецептуры/i, /Паста карбонара/]);
  const { text } = await pages.waitForBlock([/выручка/i, PARTIAL, /нет рецептуры/i]);
  expect(text, 'above the dishes').not.toMatch(/порци/i);

  answerWith(soldDish(1, 'Паста карбонара', 'no_recipe'), soldDish(2, 'Борщ', 'unmatched'));
  await pages.openShift(FULL_SHIFT_ID);
  expect((await pages.waitForBlock([PARTIAL, /не посчитаны 2 блюда/i])).text).not.toMatch(/порци/i);
});

test('what was not on the stock is named, also after it has come, and the next shift is all right', async ({ page, shop, stock, trade }) => {
  const [chicken, sauce, salt] = [await shop.goods(), await shop.preparation(), await shop.goods()];
  const caesar = await shop.dish([take(sauce, '0.03'), take(chicken, '0.15'), take(salt, '0.001')]);
  const [pasta, soup] = [shop.bareDish(), await shop.dish([take(chicken, '0.1')])];
  await shop.open([[chicken, '10', '340']], 200);
  // Two receipts: what is missing twice is named once.
  const shift = shop.shift([shop.receipt(120, shop.line(caesar, '2')), shop.receipt(110, shop.line(caesar, '1'), shop.line(pasta, '1'), shop.line(soup, '1'))]);
  const { id } = await shop.sell(shift);
  const byName = (names: readonly string[]) => names.toSorted((one, other) => (one < other ? -1 : 1));

  const missing = await trade.api.missingIn(id);
  expect(byName(missing.get(caesar.code) ?? [])).toEqual(byName([sauce.name, salt.name]));
  expect([missing.get(pasta.code), missing.get(soup.code)], 'no recipe, and nothing missing').toEqual([[], []]);

  await shop.open([[sauce, '2', '300']], 60);
  await shop.receive([[salt, '1', '20']], 60);
  const next = await shop.sell(shop.shift([shop.receipt(30, shop.line(caesar, '10'))]));
  await shop.check('counted later');
  expect(byName((await trade.api.missingIn(id)).get(caesar.code) ?? []), 'at the moment of the sale it was missing').toEqual(byName([sauce.name, salt.name]));
  expect((await trade.api.missingIn(next.id)).get(caesar.code)).toEqual([]);

  const pages = pagesOf(stock, page);
  await pages.openShift(id);
  const row = await pages.waitForBlock([new RegExp(caesar.name), /не было/i, new RegExp(sauce.name), new RegExp(salt.name), /остат/i]);
  expect(row.text).not.toMatch(new RegExp(`${soup.name}|${chicken.name}`));
  await pages.openShift(next.id);
  await pages.expectText(new RegExp(caesar.name));
  await pages.expectNoText(ANY_REASON);
});
