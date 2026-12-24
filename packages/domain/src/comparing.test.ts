import { expect, test } from 'vitest';

import { decimal } from './index.ts';

test.each([
  ['0.02', '0.015', true],
  ['0.015', '0.015', false],
  ['0.01', '0.015', false],
  ['-1', '-2', true],
  ['12345678901234567.89', '12345678901234567.88', true],
])('%s is more than %s: %s', (one, other, expected) => {
  expect(decimal(one).isMoreThan(other)).toBe(expected);
  expect(decimal(one).isMoreThan(decimal(other))).toBe(expected);
});

test.each([
  ['-0.5', '0.5'],
  ['0.5', '0.5'],
  ['0', '0'],
])('%s without its sign is %s', (value, expected) => {
  expect(decimal(value).absolute().toString()).toBe(expected);
});
