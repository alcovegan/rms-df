import { expect, test } from 'vitest';

import { formatAveragePrice, formatPrice, formatQuantity } from './format.ts';

const plain = (text: string) => text.replaceAll(/\s/g, ' ');

test.each([
  [formatQuantity('14.5', 'kg'), '14,5 кг'],
  [formatQuantity('999999.999', 'l'), '999 999,999 л'],
  [formatQuantity('1200', 'piece'), '1 200 шт'],
  [formatQuantity('0', 'kg'), '0 кг'],
  [formatAveragePrice('353.10', 'kg'), '353,10 ₽/кг'],
  [formatAveragePrice('340', 'kg'), '340,00 ₽/кг'],
  [formatPrice('360', 'kg'), '360 ₽/кг'],
  [formatPrice('12.5', 'piece'), '12,50 ₽/шт'],
])('%s', (shown, expected) => {
  expect(plain(shown)).toBe(expected);
});
