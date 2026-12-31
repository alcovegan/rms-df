import { expect, test } from 'vitest';

import { describeAddedDetails, describeChange } from './describe-entry.ts';

test('a change names what was and what is now', () => {
  expect(describeChange({ field: 'name', from: 'Кофейня', to: 'Кофейня на Мира' })).toBe('Название исправлено: было «Кофейня», стало «Кофейня на Мира»');
  expect(describeChange({ field: 'city', from: 'Приозёрск', to: 'Верхний Яр' })).toBe('Город исправлен: был «Приозёрск», стал «Верхний Яр»');
  expect(describeChange({ field: 'umbrellaBrand', from: null, to: 'Лукошко' })).toBe('Зонтичный бренд исправлен: не было, стал «Лукошко»');
  expect(describeChange({ field: 'umbrellaBrand', from: 'Лукошко', to: null })).toBe('Зонтичный бренд исправлен: был «Лукошко», теперь нет');
});

test('something new is told together with what it was added with', () => {
  expect(describeAddedDetails({ kind: 'venue', name: 'Кофейня', cityName: 'Приозёрск', address: 'ул. Мира, 1', brandNames: ['Кофе', 'Пироги'], warehouseName: 'Склад Кофейня' })).toEqual([
    'Приозёрск, ул. Мира, 1',
    'Бренды: Кофе, Пироги',
    'Склад: Склад Кофейня',
  ]);
  expect(describeAddedDetails({ kind: 'warehouse', name: 'Общий', venueName: null })).toEqual(['Общий склад группы']);
  expect(describeAddedDetails({ kind: 'brand', name: 'Суши', umbrellaBrandName: 'Лукошко' })).toEqual(['Входит в зонтичный бренд: Лукошко']);
  expect(describeAddedDetails({ kind: 'city', name: 'Приозёрск' })).toEqual([]);
});
