import { describe, expect, test } from 'vitest';

import { calculateWarehouse, decimal, type LedgerEntry, type RecordedMovement, type RecordedSale, withPrices } from './index.ts';

const NOON = new Date('2026-12-25T09:00:00.000Z');
const EARLIER = new Date('2026-12-25T08:00:00.000Z');

function bring(quantity: string, price: string, changes: Partial<RecordedMovement> = {}): RecordedMovement {
  return { kind: 'goods_receipt', stockItemId: 'oil', quantity: decimal(quantity), price: decimal(price), happenedAt: EARLIER, recordingOrder: 1, lineNumber: 1, ...changes };
}
function sell(quantity: string, tillShiftId = 'a', dishCode = '1', happenedAt = NOON): RecordedSale {
  return { kind: 'sale', happenedAt, tillShiftId, dishCode, ingredients: [{ stockItemId: 'oil', quantity: decimal(quantity) }] };
}
const costsOf = (entries: readonly LedgerEntry[], of: readonly RecordedSale[]) => {
  const { sales } = calculateWarehouse(entries);
  return of.map((sale) => sales.get(sale)?.total?.toString());
};

test('money has ten decimal places, and exactly half of the last one goes away from zero', () => {
  // 0.01 x 0.000000005 = 0.00000000005
  const half = sell('0.000000005');
  expect(costsOf([bring('1', '0.01'), half], [half])).toEqual(['0.0000000001']);
  const less = sell('0.0000000049');
  expect(costsOf([bring('1', '0.01'), less], [less])).toEqual(['0']);
  // The same for what is not there: 0.01 for the litre and half of the last digit for the rest.
  const more = sell('1.000000005');
  expect(costsOf([bring('1', '0.01'), more], [more])).toEqual(['0.0100000001']);
});

test('what closes a part of a minus is rounded the same way on both sides, and nothing gets lost', () => {
  // 3 are lacking for 1, and 2 of them come: 0.6666666667 of it is paid, 0.3333333333 stays.
  const entries = [bring('3', '0'), bring('3', '0.33', { lineNumber: 2 }), bring('1', '0.01', { lineNumber: 3 }), sell('10'), bring('2', '1', { happenedAt: new Date(NOON.getTime() + 1) })];
  const { balances, difference } = calculateWarehouse(entries);

  // 1.00 for 7: three that are lacking cost 0.4285714286, two thirds of that are 0.2857142857.
  expect(balances.get('oil')?.cost.toString()).toBe('-0.1428571429');
  expect(difference.toString()).toBe('1.7142857143');
});

describe('sales of the same moment', () => {
  test('go by the id of the shift and then by the code, sign by sign and not as a language would sort them', () => {
    const [ten, nine, large, small] = [sell('1.1', 'a', '10'), sell('1.3', 'a', '9'), sell('0.7', 'B', '1'), sell('1.9', 'b', '1')];
    const inOrder = (entries: readonly LedgerEntry[]) => [...calculateWarehouse(entries).sales.keys()].map(({ tillShiftId, dishCode }) => `${tillShiftId} ${dishCode}`);

    for (const entries of [[ten, nine, large, small], [small, large, nine, ten]]) {
      expect(inOrder([...entries, bring('9', '1')])).toEqual(['B 1', 'a 10', 'a 9', 'b 1']);
    }
  });

  test('come after the documents of that moment, in whatever order the database returns them', () => {
    const sale = sell('1');
    const [first, second] = [bring('1', '100'), bring('1', '200', { happenedAt: NOON, recordingOrder: 9 })];

    expect([[first, second, sale], [sale, second, first], [second, sale, first]].map((entries) => costsOf(entries, [sale])[0])).toEqual(['150', '150', '150']);
  });
});

test('another price of a line leaves the sales alone and changes only the document that is meant', () => {
  const entries: LedgerEntry[] = [bring('1', '100'), bring('1', '100', { recordingOrder: 2 }), sell('1')];
  const corrected = withPrices(entries, 1, new Map([[1, decimal('300')]]));

  expect(corrected.map((entry) => ('price' in entry ? entry.price.toString() : entry.kind))).toEqual(['300', '100', 'sale']);
  expect(withPrices(entries, 1, new Map([[2, decimal('300')]]))).toEqual(entries);
});

test('a sale that would bring something is a mistake of the program', () => {
  expect(() => calculateWarehouse([bring('1', '1'), sell('-1')])).toThrow(/sale cannot take less/);
});

describe('what comes into a minus', () => {
  const LATER = new Date(NOON.getTime() + 1);
  const balanceOf = (entries: readonly LedgerEntry[]) => {
    const { balances, difference } = calculateWarehouse(entries);
    const oil = balances.get('oil');
    return `${oil?.quantity.toString()} for ${oil?.cost.toString()}, difference ${difference.toString()}`;
  };

  test('closes nothing if it is nothing', () => {
    expect(balanceOf([bring('1', '100'), sell('2'), bring('0', '50', { happenedAt: LATER })])).toBe('-1 for -100, difference 0');
  });

  test('leaves no money behind if it closes the minus exactly, however many digits its price has', () => {
    expect(balanceOf([bring('1', '100'), sell('2'), bring('1', '0.00000000001', { happenedAt: LATER })])).toBe('0 for 0, difference -99.99999999999');
  });

  test('closes it line by line in the order of the receipt, in whatever order the database returns them', () => {
    // One is lacking for 50. The first line closes that for 100, the second one stays.
    const before = [bring('1', '50'), sell('2')];
    const [first, second] = [bring('1', '100', { happenedAt: LATER }), bring('1', '200', { happenedAt: LATER, lineNumber: 2 })];

    expect(balanceOf([...before, first, second])).toBe('1 for 200, difference 50');
    expect(balanceOf([...before, second, first])).toBe('1 for 200, difference 50');
  });
});
