import { expect, test } from 'vitest';

import { orderInAddress, receiptAddress, redirectFrom } from './addresses.ts';

test('the start address leads to the state of the system until there is a page of its own', () => {
  expect(redirectFrom('/')).toBe('/system');
});

test('other addresses stay as they are', () => {
  expect(redirectFrom('/system')).toBeUndefined();
});

test('the address of a receipt names its order', () => {
  expect(receiptAddress('4b3f5a52')).toBe('/stock/receipt?order=4b3f5a52');
  expect(orderInAddress(new URL(receiptAddress('a&b'), 'http://rms').search)).toBe('a&b');
  expect(orderInAddress('')).toBe('');
});
