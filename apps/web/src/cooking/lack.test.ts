import { expect, test } from 'vitest';

import { describeLack } from './lack.ts';

test.each([
  ['0.3333333333', '0.333', 'не хватает меньше 0,001 л'],
  ['0.0000000002', '0.0000000001', 'не хватает меньше 0,001 л'],
  ['1.0004', '0.9996', 'не хватает меньше 0,001 л'],
  ['0.334', '0.333', 'не хватает'],
  ['0.0001', '0', 'не хватает'],
] as const)('%s l are needed and %s are there: "%s"', (needed, available, words) => {
  expect(describeLack({ needed, available, unit: 'l' }).replaceAll(/\s/g, ' ')).toBe(words);
});
