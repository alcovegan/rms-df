import { expect, test } from 'vitest';

import { isNothingMissing } from './ask-shortages.ts';
import { shortageOf, shortagesIn } from './test-support/shortages.ts';

const NONE = shortagesIn();

test('that nothing is missing is said only of an answer without a shortage', () => {
  expect(isNothingMissing({ state: 'answered', data: NONE })).toBe(true);
  // What was loaded before stands on the page until the next answer.
  expect(isNothingMissing({ state: 'loading', data: NONE })).toBe(true);
});

test.each([
  ['something is missing', { state: 'answered', data: shortagesIn([shortageOf()]) }],
  ['nothing has come yet', { state: 'loading', data: undefined }],
  ['the server is silent', { state: 'server-down', data: undefined }],
  ['the database is away, and earlier nothing was missing', { state: 'database-down', data: NONE }],
] as const)('nobody knows, or it is not true: %s', (_what, view) => {
  expect(isNothingMissing(view)).toBe(false);
});
