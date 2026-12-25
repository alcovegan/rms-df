import { expect, test } from 'vitest';

import { findCorrections } from './ask-shift.ts';
import { hasSameNumbers } from './same-numbers.ts';
import { dishProblems, shiftTexts } from './texts.ts';

test('the numbers are the same if a person reads the same ones', () => {
  expect(hasSameNumbers({ total: '55040', receiptCount: 2 }, { total: '55040.00', receiptCount: 2 })).toBe(true);
  expect(hasSameNumbers({ total: '55040', receiptCount: 2 }, { total: '55040.01', receiptCount: 2 })).toBe(false);
  expect(hasSameNumbers({ total: '55040', receiptCount: 2 }, { total: '55040', receiptCount: 3 })).toBe(false);
});

test('a correction that has left the sum and the receipts as they were is marked, the others are not', () => {
  const version = (number: number, total: `${number}`) => ({ version: number, loadedAt: String(number), receiptCount: 2, total });
  const corrections = findCorrections([version(3, '55040'), version(2, '55040'), version(1, '54000')]);

  expect(corrections.map(({ isSameInNumbers }) => isSameInNumbers)).toEqual([true, undefined]);
});

test('the sentence for it says what the till may have changed', () => {
  expect(shiftTexts.sameNumbers).toMatch(/^[^.]*те же[^.]*блюда[^.]*время[^.]*точку продаж[^.]*\.$/);
});

test('portions sold before the products were counted: the advice is true before the opening balance and after it', () => {
  expect(dishProblems.no_price_yet.advice).toMatch(/часть.*Если начальный остаток.*ещё не введён, введите/);
});
