import { expect, test } from 'vitest';

import { explainUnknownCosts } from './explain-costs.ts';

const plain = (text: string | undefined) => text?.replaceAll(/\s/g, ' ');
const missing = (warehouseName: string, ...names: readonly string[]) => names.map((name) => ({ stockItemId: `id of ${name}`, name, warehouseName }));

test('every reason once, with the dishes of all venues and with what to do', () => {
  const reasons = explainUnknownCosts([
    { problem: 'no_recipe', revenue: '520', dishNames: ['Борщ', 'Пельмени'] },
    { problem: 'unmatched', revenue: '90', dishNames: ['Компот'] },
    { problem: 'no_recipe', revenue: '100', dishNames: ['Борщ', 'Кисель', 'Сырники'] },
  ]);
  expect(reasons.map(({ text }) => plain(text))).toEqual(['Нет рецептуры: Борщ, Пельмени и ещё 2', 'RMS не знает блюдо: Компот']);
  expect(reasons[0]?.way?.address).toBe('/recipes/new');
  for (const { advice } of reasons) expect(advice).toMatch(/[а-яё]+ите/i);
});

test('what was not on the stock is named with its warehouse, one warehouse after the other', () => {
  const [reason] = explainUnknownCosts([
    { problem: 'no_price_yet', revenue: '450', dishNames: ['Цезарь'], missing: missing('Склад пиццы', 'Куриное филе', 'Соус «Цезарь»') },
    { problem: 'no_price_yet', revenue: '900', dishNames: ['Ролл'], missing: missing('Склад суши', 'Лосось', 'Нори', 'Рис', 'Соус') },
  ]);
  expect(plain(reason?.text)).toBe('На складе «Склад пиццы» не было: Куриное филе, Соус «Цезарь». На складе «Склад суши» не было: Лосось, Нори и ещё 2');
  expect(reason?.advice).toBe('Введите их начальный остаток: у следующих продаж себестоимость будет.');
  expect(reason?.way?.address).toBe('/stock/opening');
});

test('a number never stands alone at the beginning of a line', () => {
  const [reason] = explainUnknownCosts([{ problem: 'no_recipe', revenue: '1', dishNames: ['А', 'Б', 'В', 'Г', 'Д'] }]);
  expect(reason?.text).toMatch(/и ещё\u00A03$/);
});

test('a recipe alone gives no cost if its products were not on the stock before the sale', () => {
  const [reason] = explainUnknownCosts([{ problem: 'no_recipe', revenue: '1', dishNames: ['Борщ'] }]);
  expect(reason?.advice).toMatch(/если продукты уже были на складе/);
});

test('an earlier server names only the dishes, and that leads to the opening balance too', () => {
  expect(explainUnknownCosts([{ problem: 'no_price_yet', revenue: '1', dishNames: ['Стейк рибай'] }])).toMatchObject([{ text: 'На складе не было продуктов для блюд: Стейк рибай', way: { address: '/stock/opening' } }]);
});

test('a dish that the till has not named is not left out in silence', () => {
  expect(explainUnknownCosts([{ problem: 'unmatched', revenue: '1', dishNames: [] }])).toMatchObject([{ text: 'RMS не знает блюда: без названия' }]);
});
