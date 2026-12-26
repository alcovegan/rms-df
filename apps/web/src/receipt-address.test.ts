import { expect, test } from 'vitest';

import { orderInAddress, receiptAddress } from './addresses.ts';

test('the address of a receipt names its order', () => {
  expect(receiptAddress('4b3f5a52')).toBe('/stock/receipt?order=4b3f5a52');
  expect(orderInAddress(new URL(receiptAddress('a&b'), 'http://rms').search)).toBe('a&b');
  expect(orderInAddress('')).toBe('');
});
