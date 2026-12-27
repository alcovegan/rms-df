import { describe, expect, test } from 'vitest';

import type { Unit } from '../stock/units.ts';
import type { CountLine, Difference } from './ask-count.ts';
import { describeDifference, describeSum, explainBelowZero, findFirstDifference, inOrderOfResult } from './describe-difference.ts';
import { describeRest } from './texts.ts';

const difference = (quantityDifference: Difference['quantityDifference'], costDifference: Difference['costDifference']) => ({ quantityDifference, costDifference });
/** What a person sees, with ordinary spaces. */
const plain = (text: string) => text.replaceAll(/\s/g, ' ');

test.each<[string, Difference['quantityDifference'], Difference['costDifference'], Unit, string]>([
  ['S4', '-0.8', '-282.4827586207', 'kg', 'Недостача 0,8 кг на 282,48 ₽'],
  ['too much', '3.5', '875.5', 'l', 'Излишек 3,5 л на 875,50 ₽'],
  ['large numbers', '-999999.999', '-299999999.7', 'kg', 'Недостача 999 999,999 кг на 299 999 999,70 ₽'],
  ['less than a gram and less than a kopeck', '-0.0004', '-0.0036', 'kg', 'Недостача меньше 0,001 кг на сумму меньше копейки'],
  ['less than a gram of something dear', '0.0004', '12', 'kg', 'Излишек меньше 0,001 кг на 12,00 ₽'],
  ['goods that really cost nothing', '-2', '0', 'piece', 'Недостача 2 шт на 0 ₽'],
  ['nothing at all', '0', '0', 'kg', 'Сходится'],
])('%s', (_what, quantity, cost, unit, text) => {
  expect(plain(describeDifference(difference(quantity, cost), unit).text)).toBe(text);
});

const line = (name: string, now: Difference, first = now): CountLine => ({ stockItemId: name, name, unit: 'kg', counted: '1', ...now, atRecording: first });
const NOTHING: Difference = { bookQuantity: '1', quantityDifference: '0', costDifference: '0' };
const LESS: Difference = { bookQuantity: '3', quantityDifference: '-2', costDifference: '-20' };
const MORE: Difference = { bookQuantity: '0', quantityDifference: '1', costDifference: '10' };

test('shortages come first, then surpluses, then what agrees, each in the order of the count', () => {
  const lines = [line('мука', NOTHING), line('яйцо', MORE), line('соль', LESS), line('масло', MORE), line('лук', LESS)];

  expect(inOrderOfResult(lines).map(({ name }) => name)).toEqual(['соль', 'лук', 'яйцо', 'масло', 'мука']);
});

describe('a difference that is not the one of the recording', () => {
  test('is told as it was at first', () => {
    expect(plain(findFirstDifference(line('масло', LESS, MORE)) ?? '')).toBe('Сначала: излишек 1 кг на 10,00 ₽');
    expect(findFirstDifference(line('масло', LESS, NOTHING))).toBe('Сначала: сходится');
  });

  test('is nothing if a person could not tell the two apart', () => {
    expect(findFirstDifference(line('масло', LESS))).toBeUndefined();
    expect(findFirstDifference(line('масло', LESS, { ...LESS, costDifference: '-20.0000000001' }))).toBeUndefined();
  });
});

describe('books below zero', () => {
  const below = (kind?: CountLine['kind']): CountLine => ({ ...line('соус', { ...MORE, bookQuantity: '-2' }), kind });

  test.each([undefined, 'goods'] as const)('goods (%s): most likely a receipt is missing', (kind) => {
    expect(explainBelowZero(below(kind))).toMatch(/не записана приёмка/);
  });

  test('goods whose receipt was recorded after the count: only another count helps', () => {
    expect(explainBelowZero(below('goods'))).toContain('Если вы её уже записали после подсчёта, посчитайте товар ещё раз.');
  });

  test('a preparation is made and never received', () => {
    const text = explainBelowZero(below('preparation'));
    expect(text).toMatch(/не записано приготовление\..*посчитайте .* ещё раз/);
    expect(text).not.toMatch(/приёмк/);
  });

  test('nothing is said about books that are not', () => {
    expect(explainBelowZero(line('соль', LESS))).toBeUndefined();
    expect(explainBelowZero(line('соль', MORE))).toBeUndefined();
  });
});

test('a sum says that there is nothing instead of 0, but only if there is nothing', () => {
  const lines = [line('соль', LESS)];
  expect(plain(describeSum(lines, 'shortage', '20'))).toBe('20,00 ₽');
  expect(describeSum(lines, 'surplus', '0')).toBe('нет');
  expect(plain(describeSum(lines, 'shortage', '0.001'))).toBe('меньше копейки');
  expect(plain(describeSum(lines, 'shortage', '0'))).toBe('0 ₽');
});

test.each([
  [1, 'остался 1 товар, он ждёт в форме.'],
  [3, 'остальные 3 товара ждут в форме.'],
  [15, 'остальные 15 товаров ждут в форме.'],
  [21, 'остался 21 товар, он ждёт в форме.'],
])('what still waits after a part: %d', (count, words) => {
  expect(describeRest(count)).toContain(words);
});
