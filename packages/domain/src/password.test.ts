import { expect, test } from 'vitest';

import { findPasswordProblem } from './password.ts';

test.each([
  ['', 'too_short'],
  ['1234567', 'too_short'],
  ['12345678', undefined],
  ['        ', undefined],
  // Seven signs for a person, fourteen units for JavaScript.
  ['🍕'.repeat(7), 'too_short'],
  ['🍕'.repeat(8), undefined],
  ['а'.repeat(200), undefined],
  ['а'.repeat(201), 'too_long'],
])('%j: %s', (password, problem) => {
  expect(findPasswordProblem(password)).toBe(problem);
});
