import { expect, test } from 'vitest';

import { formatPlainPercent } from './format.ts';
import { formatChange, formatPoints, formatSignedMoney } from './signed-format.ts';

const plain = (text: string) => text.replaceAll('\u00A0', ' ');

test('every difference has its sign, and nothing has none', () => {
  expect(['1039.5', '-234.5', '0', '-0.001'].map((amount) => plain(formatSignedMoney(amount as `${number}`)))).toEqual(['+1 039,50 ₽', '−234,50 ₽', '0,00 ₽', '0,00 ₽']);
  expect(['0.8', '-0.5', '0', '12'].map((points) => plain(formatPoints(points as `${number}`)))).toEqual(['+0,8 п. п.', '−0,5 п. п.', '0,0 п. п.', '+12,0 п. п.']);
  expect(['25', '-1.5', '0'].map((percent) => plain(formatChange(percent as `${number}`)))).toEqual(['+25 %', '−1,5 %', '0 %']);
});

test('a target is written as somebody has typed it', () => {
  expect([plain(formatPlainPercent('13')), plain(formatPlainPercent('27.5'))]).toEqual(['13 %', '27,5 %']);
});
