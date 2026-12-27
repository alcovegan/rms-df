import { expect, test } from 'vitest';

import { foodCostTargetSchema, isSameTarget, toTarget } from './target-body.ts';

const ANNA = '019b7000-0000-7000-8000-000000000501';
const BODY = { id: '4b3f5a52-61a7-4c55-9d5e-0c3c0f1f2a10', venueId: '019b7000-0000-7000-8000-000000000301', percent: '9' };
const contentOf = (changes: object = {}, author = ANNA) => toTarget(foodCostTargetSchema.parse({ ...BODY, ...changes }), author);

test('9.0 is the same target as 9', () => {
  expect(isSameTarget(contentOf(), contentOf({ percent: '9.0' }))).toBe(true);
});

test.each([
  ['a tenth more', contentOf({ percent: '9.1' })],
  ['another venue', contentOf({ venueId: '019b7000-0000-7000-8000-000000000302' })],
  ['another person', contentOf({}, '019b7000-0000-7000-8000-000000000502')],
])('%s is another one', (_what, other) => {
  expect(isSameTarget(contentOf(), other)).toBe(false);
});
