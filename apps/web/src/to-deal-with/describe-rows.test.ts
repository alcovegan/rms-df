import { expect, test } from 'vitest';

import type { ToDealWith } from './ask-to-deal-with.ts';
import { type Row, toRows } from './describe-rows.ts';
import { belowZeroOf, riseOf, unknownOf } from './test-support/to-deal-with.ts';

const plain = (text: string): string => text.replaceAll(/\s/g, ' ');

const TELL = 'Сообщите тому, кто настраивает систему.';

function rowsOf(changes: Partial<ToDealWith>): Row[] {
  return toRows({ priceRises: [], belowZero: [], unknownDishes: [], ...changes }).map((row) => ({ ...row, heading: plain(row.heading), text: plain(row.text) }));
}

test('goods that have become dearer', () => {
  const rows = rowsOf({ priceRises: [riseOf()] });
  expect(rows).toMatchObject([
    { heading: 'Подорожало на 13,5 %: Куриное филе', text: 'Было 340 ₽, стало 386 ₽ за кг. Поставка вышла дороже на 1 748,00 ₽.', money: '1748', address: '/price-rises' },
  ]);
  expect(rows[0]?.place).toMatch(/^Склад пиццы на Речной/);
  const [later] = rowsOf({ priceRises: [riseOf({ receipts: 3, percent: '50', earlierPrice: '106.6666666666', price: '160', unit: 'l' })] });
  expect(later).toMatchObject({ heading: 'Подорожало на 50 %: Куриное филе', text: 'Было 106,67 ₽, стало 160 ₽ за л. Поставки вышли дороже на 1 748,00 ₽.' });
});

test('below zero: what was probably forgotten, and never any money', () => {
  const rows = rowsOf({ belowZero: [belowZeroOf(), belowZeroOf({ stockItemId: 'sauce', name: 'Соус', unit: 'kg', kind: 'preparation', quantity: '-0.0004' })] });
  expect(rows).toMatchObject([
    { heading: 'Молоко: по учёту меньше нуля', text: '−3,4 л. Скорее всего, не записали приёмку.', place: 'Склад суши' },
    { heading: 'Соус: по учёту меньше нуля', text: 'минус меньше 0,001 кг. Скорее всего, не записали приготовление.' },
  ]);
  for (const { address } of rows) expect(address).toMatch(/^\/stock(\?|$)/);
  expect(rows.every(({ money }) => money === undefined)).toBe(true);
});

test('one unknown dish: its name and portions, and the way to the last day with such a sale', () => {
  const rows = rowsOf({ unknownDishes: [unknownOf()] });
  expect(rows).toMatchObject([
    { heading: 'RMS не знает блюдо «Том-ям новогодний», код 00031', text: `За 28 дней продали 14 порций на 6 860,00 ₽, себестоимость не посчитана. ${TELL}`, address: '/venues/venue/2026-12-25' },
  ]);
  expect(rows[0]?.place).toContain('Лукошко на Пушкина');
});

const dishes = (...names: readonly string[]) => names.map((dishName) => ({ dishCode: '', dishName, quantity: '1' as const }));

test.each([
  [dishes('Плов', 'Лагман'), 'RMS не знает 2 блюда из кассы', 'Плов, Лагман.'],
  [dishes('Плов', 'Лагман', 'Самса', 'Айран', 'Чай'), 'RMS не знает 5 блюд из кассы', 'Плов, Лагман и ещё 3.'],
  [dishes('Плов', ''), 'RMS не знает 2 блюда из кассы', 'Плов, блюдо без названия.'],
  [dishes(''), 'RMS не знает блюдо без названия', 'За 28 дней'],
])('unknown dishes %j', (sold, heading, beginning) => {
  const [row] = rowsOf({ unknownDishes: [unknownOf({ dishes: sold })] });
  expect(row?.heading).toBe(heading);
  expect(row?.text.startsWith(beginning)).toBe(true);
});

test('what has brought in nothing has no sum and no zero, and stands at the end', () => {
  const free = unknownOf({ sum: '0', dishes: [{ dishCode: '', dishName: 'Комплимент', quantity: '3' }] });
  const returned = unknownOf({ sum: '-450', dishes: [{ dishCode: '7', dishName: 'Плов', quantity: '-1' }] });
  const several = unknownOf({ sum: '0', dishes: dishes('Чай', 'Морс') });
  const rows = rowsOf({ unknownDishes: [free, returned, several, unknownOf({ sum: '100' })] });
  expect(rows.map(({ money, text }) => [money, text])).toEqual([
    ['100', `За 28 дней продали 14 порций на 100,00 ₽, себестоимость не посчитана. ${TELL}`],
    [undefined, `За 28 дней продали 3 порции, себестоимость не посчитана. ${TELL}`],
    [undefined, `Есть в продажах за 28 дней, себестоимость не посчитана. ${TELL}`],
    [undefined, `Чай, Морс. Есть в продажах за 28 дней, себестоимость не посчитана. ${TELL}`],
  ]);
});

test('without a venue the row names the till, if RMS knows it, and leads to the shifts', () => {
  const nowhere = { venueId: null, venueName: null };
  const rows = rowsOf({ unknownDishes: [unknownOf(nowhere), unknownOf({ ...nowhere, pointOfSaleName: null }), unknownOf({ ...nowhere, pointOfSaleName: null })] });
  expect(rows.map(({ place, address }) => [place, address])).toEqual([['Касса на Пушкина', '/shifts'], ['Касса, которой RMS не знает', '/shifts'], ['Касса, которой RMS не знает', '/shifts']]);
  expect(new Set(rows.map(({ key }) => key)).size).toBe(3);
});

test('warehouses and tills of one name are told apart by venue and city', () => {
  const [forest, river] = [{ venueId: 'forest', venueName: 'Лесная', cityName: 'Лесногорье' }, { venueId: 'river', venueName: 'Лесная', cityName: 'Верхний Яр' }];
  const rows = rowsOf({
    priceRises: [riseOf({ warehouseName: 'Кухня', ...forest })],
    belowZero: [belowZeroOf({ warehouseName: 'Кухня', ...river }), belowZeroOf({ warehouseName: 'Общий', venueId: null, cityName: null })],
    unknownDishes: [unknownOf({ pointOfSaleName: 'Касса', ...forest }), unknownOf({ pointOfSaleName: 'Касса', ...river, sum: '1' }), unknownOf({ venueId: null, venueName: null, cityName: null, sum: '0' })],
  });
  expect(rows.map(({ place }) => place)).toEqual(['Касса, Лесная, Лесногорье', 'Кухня, Лесная, Лесногорье', 'Касса, Лесная, Верхний Яр', 'Касса на Пушкина', 'Кухня, Лесная, Верхний Яр', 'Общий']);
});

test('below zero leads to its own warehouse, and in a part of the group the dearer goods to the list of the part', () => {
  const rows = toRows({ priceRises: [riseOf()], belowZero: [belowZeroOf()], unknownDishes: [] }, '/cities/forest/price-rises');
  expect(rows.map(({ address }) => address)).toEqual(['/cities/forest/price-rises', '/stock?warehouse=sushi']);
});

test('the largest money first, whatever it is, and what has none at the end by name', () => {
  const rows = rowsOf({
    priceRises: [riseOf({ name: 'Рис', extraCost: '900.5' }), riseOf({ stockItemId: 'salt', name: 'Соль', extraCost: '30' })],
    belowZero: [belowZeroOf({ name: 'Анис' }), belowZeroOf({ name: 'Уксус' })],
    unknownDishes: [unknownOf({ sum: '1000' }), unknownOf({ sum: '900.4' })],
  });
  expect(rows.map(({ money, heading }) => money ?? heading.split(':')[0])).toEqual(['1000', '900.5', '900.4', '30', 'Анис', 'Уксус']);
});

test('the code is told only of a single dish, also if it has no name', () => {
  const headings = (sold: ReturnType<typeof unknownOf>['dishes']) => rowsOf({ unknownDishes: [unknownOf({ dishes: sold })] }).map(({ heading }) => heading);
  expect(headings([{ dishCode: '00032', dishName: '', quantity: '1' }])).toEqual(['RMS не знает блюдо без названия, код 00032']);
  expect(headings([{ dishCode: '', dishName: 'Чай', quantity: '1' }])).toEqual(['RMS не знает блюдо «Чай»']);
  expect(headings([{ dishCode: '1', dishName: 'Чай', quantity: '1' }, { dishCode: '2', dishName: 'Морс', quantity: '1' }])).toEqual(['RMS не знает 2 блюда из кассы']);
});

test('less than a kopeck more is said in words', () => {
  const texts = rowsOf({ priceRises: [riseOf({ extraCost: '0.004' }), riseOf({ stockItemId: 'salt', extraCost: '0.001', receipts: 2 })] }).map(({ text }) => text.split('. ')[1]);
  expect(texts).toEqual(['Поставка вышла дороже меньше чем на копейку.', 'Поставки вышли дороже меньше чем на копейку.']);
});
