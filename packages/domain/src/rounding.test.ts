import { expect, test } from 'vitest';

import { decimal, roundToKopecks } from './index.ts';

test('rounds', () => {
  expect(roundToKopecks(decimal('10.04')).toString()).toBe('10');
});
