import { describe, expect, test } from 'vitest';

import { cookingRefusalsFor } from './cooking/texts.ts';
import { explainBelowZero } from './count/describe-difference.ts';
import { explainUnknownCosts } from './morning/explain-costs.ts';
import { describeNothingOrdered } from './purchases/texts.ts';
import { describeProblem } from './shifts/cost-reason.ts';
import { describeNeverCounted } from './shortages/texts.ts';
import { describeCountedAfter } from './stock/describe-arrival.ts';
import { describeBelowZero, describeEmptyStock } from './stock/texts.ts';
import { describeMeaning } from './to-deal-with/texts.ts';
import { whoDoesForGroup, whoDoesIt } from './who-does-it.ts';

/** «Запишите», «введите», «посчитайте», «нажмите», «приготовьте»: a request to the reader. «Сообщите» anybody can. */
const ORDERS = /(запишите|введите|посчитайте|нажмите|укажите|задайте|исправьте|примите)/i;
const ITEM = { bookQuantity: '-2' as const, kind: 'goods' as const };
const WHO_WRITES = whoDoesForGroup('recipe', 'closed') ?? '';
const unknown = (problem: 'no_recipe' | 'no_price_yet') => [{ problem, revenue: '450' as const, dishNames: ['Цезарь'] }];

describe('whoever cannot follow an advice is told who does it', () => {
  test.each([
    ['a recipe is missing', explainUnknownCosts(unknown('no_recipe'), () => 'closed')[0]?.advice, WHO_WRITES],
    ['a product has no cost', explainUnknownCosts(unknown('no_price_yet'), () => 'closed')[0]?.advice, whoDoesIt.opening],
    ['the same at a dish', describeProblem('no_recipe', undefined, WHO_WRITES).advice, WHO_WRITES],
    ['the same at a dish with the names of the products', describeProblem('no_price_yet', [{ stockItemId: 'a', name: 'Соус' }], whoDoesIt.opening).advice, whoDoesIt.opening],
    ['nothing can be cooked', cookingRefusalsFor(WHO_WRITES).no_recipe?.explanation, WHO_WRITES],
    ['nobody has counted', describeNeverCounted(false, whoDoesIt.count).explanation, whoDoesIt.count],
    ['the same in a city', describeNeverCounted(true, whoDoesIt.count).explanation, whoDoesIt.count],
    ['nothing is ordered', describeNothingOrdered(false, undefined), whoDoesIt.order],
    ['a warehouse is empty', describeEmptyStock({ mayReceive: false, mayKeep: false }), whoDoesIt.opening],
    ['a warehouse is below zero', describeBelowZero({ mayReceive: false, mayKeep: false }), whoDoesIt.receipt],
    ['a count is below zero', explainBelowZero(ITEM, { mayReceive: false, mayKeep: false }), whoDoesIt.receipt],
    ['a preparation in it is', explainBelowZero({ ...ITEM, kind: 'preparation' }, { mayReceive: true, mayKeep: false }), whoDoesIt.cooking],
  ])('%s', (_what, text, who) => {
    expect(text).toContain(who);
    expect(text).not.toMatch(ORDERS);
  });

  test('of two advices only the one that they can follow stays', () => {
    const receiver = { mayReceive: true, mayKeep: false };
    expect(describeBelowZero(receiver)).toMatch(/приёмку, запишите её.*Приготовление записывает управляющий\./);
    expect(describeEmptyStock(receiver)).toMatch(/Начальный остаток вводит управляющий\..*примите первый товар/);
    expect(explainBelowZero(ITEM, receiver)).toMatch(/Запишите её(?!.*посчитайте)/);
    expect(describeNothingOrdered(true, whoDoesForGroup('agreedPrice', 'closed'))).toMatch(/Договорную цену вносит менеджер по закупкам\..*«Заказать»/);
    expect(describeCountedAfter('2026-12-27T11:00:00.000Z', new Date('2026-12-27T12:00:00.000Z'), false)).toMatch(/товар считает он\.$/);
    expect(describeMeaning(false)).toContain('должен исправить управляющий');
  });
});

test('a way is offered only to those for whom it is open, and for the venue that lacks something', () => {
  const venues = [{ id: 'station', unknownCosts: unknown('no_recipe') }, { id: 'forest', unknownCosts: unknown('no_price_yet') }];
  const asked: unknown[] = [];
  const reasons = explainUnknownCosts(venues.flatMap(({ unknownCosts }) => unknownCosts), (address, where) => {
    asked.push([address, where]);
    return 'open';
  }, venues);
  expect(reasons.map(({ way }) => way?.address)).toEqual(['/recipes/new', '/stock/opening']);
  expect(asked).toContainEqual(['/stock/opening', ['forest']]);
});

test('a chef of one city is not told that a chef writes recipes', () => {
  expect(whoDoesForGroup('recipe', 'open')).toBeUndefined();
  expect(whoDoesForGroup('recipe', 'common')).toBe('Рецептуру записывает шеф-повар, чья роль действует на всю группу.');
});
