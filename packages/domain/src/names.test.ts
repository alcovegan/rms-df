import { expect, test } from 'vitest';

import { findTextProblem, isSameName, LONGEST_NAME, tidyText } from './names.ts';

test.each([
  ['Приозёрск', 'ПРИОЗЕРСК'],
  ['Приозёрск', '  приозёрск '],
  ['Верхний Яр', 'верхний \u00A0  яр'],
  // The same letter, once as one character and once as two.
  ['Ёлка', 'Е\u0308лка'],
])('%j and %j are one name', (one, other) => {
  expect(isSameName(one, other)).toBe(true);
});

test.each([
  ['Верхний Яр', 'ВерхнийЯр'],
  ['Кофе', 'Кофе 2'],
  ['Кофе', 'Кафе'],
  ['Май', 'Маи'],
])('%j and %j are two names', (one, other) => {
  expect(isSameName(one, other)).toBe(false);
});

test('a name stays as it was typed, only the needless spaces go', () => {
  expect(tidyText('  Кофейня   НА Мира ')).toBe('Кофейня НА Мира');
});

test.each([
  ['', 'missing'],
  ['   ', 'missing'],
  ['а'.repeat(LONGEST_NAME), undefined],
  [` ${'а'.repeat(LONGEST_NAME)} `, undefined],
  ['а'.repeat(LONGEST_NAME + 1), 'too_long'],
  ['🍕'.repeat(LONGEST_NAME), undefined],
  ['Кофе\nна Мира', 'unreadable'],
  ['Кофе\u0000', 'unreadable'],
  ['Кофе\u007F', 'unreadable'],
])('%j as a name: %s', (text, problem) => {
  expect(findTextProblem(text, LONGEST_NAME)).toBe(problem);
});
