import { expect, test } from 'vitest';

import { explainUnknownCosts } from './explain-costs.ts';

test('every reason once, with the dishes of all venues and with what to do', () => {
  const reasons = explainUnknownCosts([
    { problem: 'no_recipe', revenue: '520', dishNames: ['Борщ', 'Пельмени'] },
    { problem: 'unmatched', revenue: '90', dishNames: ['Компот'] },
    { problem: 'no_recipe', revenue: '100', dishNames: ['Борщ', 'Кисель', 'Сырники'] },
  ]);
  expect(reasons.map(({ text }) => text)).toEqual(['Нет рецептуры: Борщ, Пельмени и ещё 2', 'RMS не знает блюдо: Компот']);
  expect(reasons[0]?.way?.address).toBe('/recipes/new');
  for (const { advice } of reasons) expect(advice).toMatch(/[а-яё]+ите/i);
});

test('something that was not on the stock leads to the opening balance', () => {
  expect(explainUnknownCosts([{ problem: 'no_price_yet', revenue: '1', dishNames: ['Стейк рибай'] }])).toMatchObject([{ text: 'На складе не было продуктов для блюд: Стейк рибай', way: { address: '/stock/opening' } }]);
});

test('a dish that the till has not named is not left out in silence', () => {
  expect(explainUnknownCosts([{ problem: 'unmatched', revenue: '1', dishNames: [] }])).toMatchObject([{ text: 'RMS не знает блюда: без названия' }]);
});
