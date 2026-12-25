import { describe, expect, test } from 'vitest';

import type { DishProblem, SoldDish } from './ask-shift.ts';
import { describeProblem, explainMissingCost } from './cost-reason.ts';

const plain = (text: string | undefined) => text?.replaceAll(/\s/g, ' ');
const named = (...names: readonly string[]) => names.map((name) => ({ stockItemId: `id of ${name}`, name }));
const dish = (problem: DishProblem | null, dishName: string | null = 'Салат', missing?: readonly string[]): SoldDish => ({
  dishCode: '12',
  dishName,
  quantity: '1',
  sum: '450',
  cost: null,
  foodCost: null,
  problem,
  ...(missing && { missing: named(...missing) }),
});
const SAUCE = 'Соус «Цезарь»';

describe('why the cost of a shift is not known', () => {
  test.each<[string, readonly SoldDish[], string | undefined]>([
    ['an ingredient', [dish('no_price_yet', 'Цезарь', [SAUCE])], 'На складе не было: Соус «Цезарь»'],
    ['an ingredient of two dishes, once', [dish('no_price_yet', 'Цезарь', [SAUCE]), dish('no_price_yet', 'Ролл', ['Лаваш', SAUCE])], 'На складе не было: Соус «Цезарь», Лаваш'],
    ['three names', [dish('no_price_yet', 'Цезарь', ['А', 'Б', 'В'])], 'На складе не было: А, Б, В'],
    ['more than three names', [dish('no_price_yet', 'Цезарь', ['А', 'Б', 'В', 'Г'])], 'На складе не было: А, Б и ещё 2'],
    ['an earlier server that names nothing', [dish('no_price_yet')], 'Не было остатка'],
    ['a recipe', [dish('no_recipe', 'Паста карбонара')], 'Нет рецептуры: Паста карбонара'],
    ['a dish', [dish('unmatched', 'Борщ')], 'RMS не знает блюдо: Борщ'],
    ['dishes', [dish('unmatched', 'Борщ'), dish('unmatched', 'Окрошка')], 'RMS не знает блюда: Борщ, Окрошка'],
    ['a dish without a name', [dish('unmatched', null)], 'RMS не знает блюдо: Блюдо без названия'],
    ['a warehouse', [dish('no_warehouse'), dish('no_warehouse', 'Чай')], 'RMS не знает, с какого склада продаёт эта касса'],
    ['nothing: every cost is known', [dish(null)], undefined],
    ['nothing: nothing was sold', [], undefined],
  ])('%s', (_what, dishes, expected) => {
    expect(plain(explainMissingCost(dishes))).toBe(expected);
  });

  test.each([
    [2, 'Не посчитаны 2 блюда, причины ниже'],
    [5, 'Не посчитано 5 блюд, причины ниже'],
    [11, 'Не посчитано 11 блюд, причины ниже'],
    [21, 'Не посчитано 21 блюдо, причины ниже'],
    [22, 'Не посчитаны 22 блюда, причины ниже'],
  ])('several reasons of %d dishes stand below', (count, expected) => {
    const others = Array.from({ length: count - 1 }, (_, index) => dish('no_recipe', `Блюдо ${index}`));

    expect(plain(explainMissingCost([dish(null), dish('unmatched', 'Борщ'), ...others]))).toBe(expected);
  });
});

describe('the problem of one dish', () => {
  test('names every ingredient that was not there, and tells to enter the opening balance', () => {
    const [one, many] = [describeProblem('no_price_yet', named(SAUCE)), describeProblem('no_price_yet', named('А', 'Б', 'В', 'Г'))];

    expect(one.name).toBe('Не было на складе: Соус «Цезарь»');
    expect(many.name).toBe('Не было на складе: А, Б, В, Г');
    for (const { advice } of [one, many]) expect(advice).toMatch(/введите.*остаток/);
    expect(many.advice).not.toBe(one.advice);
  });

  test('stays in general words without names, and for every other problem', () => {
    expect(describeProblem('no_price_yet', undefined).name).toBe('Не было остатка');
    expect(describeProblem('no_price_yet', []).name).toBe('Не было остатка');
    expect(describeProblem('no_recipe', []).name).toBe('Нет рецептуры');
  });
});
