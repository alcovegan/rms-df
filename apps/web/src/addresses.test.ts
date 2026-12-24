import { expect, test } from 'vitest';

import { redirectFrom } from './addresses.ts';

test('the start address leads to the state of the system until there is a page of its own', () => {
  expect(redirectFrom('/')).toBe('/system');
});

test('other addresses stay as they are', () => {
  expect(redirectFrom('/system')).toBeUndefined();
});
