import { expect, test } from 'vitest';

import { formatCalendarDay } from '../lib/format.ts';
import { formatQuantity } from './format.ts';

const plain = (text: string) => text.replaceAll(/\s/g, ' ');

test.each([
  ['0.0004999999', 'меньше 0,001 кг'],
  ['0.0000000001', 'меньше 0,001 кг'],
  ['0.0005', '0,001 кг'],
  ['1234.5678999999', '1 234,568 кг'],
  ['0.000', '0 кг'],
] as const)('%s kg is shown as "%s"', (quantity, shown) => {
  expect(plain(formatQuantity(quantity, 'kg'))).toBe(shown);
});

test('a day has its year only if it is another one', () => {
  expect(formatCalendarDay('2026-02-01', '2026-12-25')).toBe('1 февраля');
  expect(formatCalendarDay('2099-02-01', '2026-12-25')).toBe('1 февраля 2099');
});
