import { expect, test } from 'vitest';

import { pauseAfter } from './use-question.ts';

const HALF_A_MINUTE = 30_000;

test('a page that asks rarely does so only while everything is well', () => {
  expect(pauseAfter({ state: 'answered' }, HALF_A_MINUTE)).toBe(HALF_A_MINUTE);
  expect(pauseAfter({ state: 'server-down' }, HALF_A_MINUTE)).toBe(3_000);
  expect(pauseAfter({ state: 'database-down' }, HALF_A_MINUTE)).toBe(3_000);
});
