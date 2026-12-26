import { describe, expect, test } from 'vitest';

import type { AgreedPrice } from './ask-suppliers.ts';
import { foresee } from './price-consequences.ts';

const TODAY = '2026-12-26';

function agreed(price: '200' | '300' | '360', validFrom: string, validTo: string | null = null): AgreedPrice {
  return { id: price, stockItemId: 'cream', name: 'Сливки 33%', unit: 'l', price, validFrom, validTo };
}
const JUNE = agreed('200', '2026-06-01');

test('a new price from today on takes the place of the one in force', () => {
  expect(foresee([JUNE], { validFrom: TODAY, validTo: null }, TODAY)).toEqual({ replaced: JUNE });
});

test('nothing is agreed yet, and the new one has no end: there is nothing to say', () => {
  expect(foresee([], { validFrom: TODAY, validTo: null }, TODAY)).toEqual({});
});

describe('a last day', () => {
  test('of some days in the past: the earlier price does not come back, so there is none today', () => {
    expect(foresee([JUNE], { validFrom: '2026-12-01', validTo: '2026-12-10' }, TODAY)).toEqual({ replaced: JUNE, gap: { from: '2026-12-11', earlier: JUNE } });
  });

  test('without an earlier price leaves nothing either', () => {
    expect(foresee([], { validFrom: TODAY, validTo: '2026-12-31' }, TODAY)).toEqual({ gap: { from: '2027-01-01' } });
  });

  test('right before the next one begins leaves no gap', () => {
    const next = agreed('360', '2027-02-01');
    expect(foresee([JUNE, next], { validFrom: TODAY, validTo: '2027-01-31' }, TODAY)).toEqual({ replaced: JUNE });
    expect(foresee([JUNE, next], { validFrom: TODAY, validTo: '2027-01-30' }, TODAY)).toEqual({ replaced: JUNE, gap: { from: '2027-01-31', until: '2027-02-01', earlier: JUNE } });
  });

  test('that nobody will live to see is as good as none', () => {
    expect(foresee([], { validFrom: TODAY, validTo: '9999-12-31' }, TODAY)).toEqual({});
  });

  test('after the next one has begun is of no importance', () => {
    expect(foresee([agreed('360', '2027-02-01')], { validFrom: TODAY, validTo: '2027-03-01' }, TODAY)).toEqual({});
  });
});

describe('a first day before the one of the price in force', () => {
  const DECEMBER = agreed('300', '2026-12-20');

  test('changes nothing from that day on', () => {
    expect(foresee([DECEMBER], { validFrom: '2026-12-01', validTo: null }, TODAY)).toEqual({ stays: DECEMBER });
  });

  test('with a gap that is over already: only what is in force matters', () => {
    expect(foresee([DECEMBER], { validFrom: '2026-12-01', validTo: '2026-12-10' }, TODAY)).toEqual({ stays: DECEMBER });
  });

  test('on the same day the new one wins', () => {
    expect(foresee([DECEMBER], { validFrom: '2026-12-20', validTo: null }, TODAY)).toEqual({ replaced: DECEMBER });
  });
});

test('a price that begins after a later one replaces that one', () => {
  const next = agreed('360', '2027-02-01');
  expect(foresee([JUNE, next], { validFrom: '2027-02-10', validTo: null }, TODAY)).toEqual({ replaced: next });
});
