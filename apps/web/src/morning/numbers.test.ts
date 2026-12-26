import { expect, test } from 'vitest';

import { pauseOfMorning } from './ask-morning.ts';
import { findAverageReceipt, findChange, findKnownRevenue, findMissingPart, signOfMoney, signOfPercent, withoutSign } from './numbers.ts';
import { venue } from './test-support/mornings.ts';

test('a sign is that of what a person sees', () => {
  expect([signOfMoney('0.005'), signOfMoney('0.004'), signOfMoney('-0.004'), signOfMoney('-0.005')]).toEqual([1, 0, 0, -1]);
  expect([signOfPercent('0.1'), signOfPercent('0'), signOfPercent('-0.1')]).toEqual([1, 0, -1]);
  expect(withoutSign('-24.310344828')).toBe('24.310344828');
});

test('the revenue is compared only if there was something before', () => {
  expect([findChange('4500', '3600'), findChange('4500', '0'), findChange('4500', null)]).toEqual(['25', undefined, undefined]);
});

test('an average receipt needs receipts', () => {
  expect([findAverageReceipt('4500', 10), findAverageReceipt('0', 0)]).toEqual(['450', undefined]);
});

test('nothing is lost of a revenue of millions', () => {
  expect(findKnownRevenue('99999999.99', '7777777.77')).toBe('92222222.22');
});

test('a part without a cost is only named if there is one', () => {
  expect([findMissingPart('520'), findMissingPart('0'), findMissingPart('0.00'), findMissingPart(null)]).toEqual(['520', undefined, undefined, undefined]);
});

test('a large group is asked about more rarely', () => {
  const venues = (count: number) => Array.from({ length: count }, (_, index) => venue(String(index)));
  expect(pauseOfMorning({ venues: venues(28) })).toBeGreaterThan(pauseOfMorning({ venues: venues(3) }));
});
