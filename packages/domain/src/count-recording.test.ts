import { describe, expect, test } from 'vitest';

import {
  calculateWarehouse,
  decimal,
  type DocumentEntry,
  type HistoryEntry,
  type RecordedCooking,
  type RecordedCount,
  type RecordedMovement,
  type RecordedSale,
  recordMovements,
  type StockBalance,
  withPrices,
} from './index.ts';

const MOMENT = Date.parse('2026-12-26T09:00:00.000Z');
/** As the server does it: a document gets its place in the order when it is written. */
const LAST = Number.MAX_SAFE_INTEGER;

function at(minute: number, recordingOrder = LAST) {
  return { happenedAt: new Date(MOMENT + minute * 60_000), recordingOrder, lineNumber: 1 };
}
function bring(kind: RecordedMovement['kind'], stockItemId: string, quantity: string, price: string, minute: number, order?: number): RecordedMovement {
  return { kind, stockItemId, quantity: decimal(quantity), price: decimal(price), ...at(minute, order) };
}
function cook(quantity: string, taken: Readonly<Record<string, string>>, minute: number, order?: number): RecordedCooking {
  const ingredients = Object.entries(taken).map(([stockItemId, amount]) => ({ stockItemId, quantity: decimal(amount) }));
  return { kind: 'cooking', stockItemId: 'sauce', quantity: decimal(quantity), ingredients, ...at(minute, order) };
}
function count(stockItemId: string, quantity: string, minute: number, order?: number): RecordedCount {
  return { kind: 'stock_count', stockItemId, quantity: decimal(quantity), ...at(minute, order) };
}
function sell(stockItemId: string, quantity: string, minute: number): RecordedSale {
  return { kind: 'sale', happenedAt: at(minute).happenedAt, tillShiftId: 'a', dishCode: '1', ingredients: [{ stockItemId, quantity: decimal(quantity) }] };
}

function shown(balances: ReadonlyMap<string, StockBalance> | undefined): Record<string, string> {
  return Object.fromEntries([...(balances ?? [])].map(([item, { quantity, cost }]) => [item, `${quantity.toString()} for ${cost.toString()}`]));
}
function shownCounts(counts: ReturnType<typeof calculateWarehouse>['counts'] | undefined): string[] {
  return [...(counts ?? [])].map(([{ stockItemId }, { bookQuantity, quantityDifference, costDifference }]) =>
    [stockItemId, bookQuantity, quantityDifference, costDifference].map(String).join(' '),
  );
}

function record(recorded: readonly HistoryEntry[], next: DocumentEntry, options?: Parameters<typeof recordMovements>[2]) {
  const result = recordMovements(recorded, [next], options);
  if (result.refusal !== undefined) throw new Error(result.refusal);
  return result;
}

const OPENING = bring('stocktake', 'oil', '10', '100', 1, 1);

describe('recording a count', () => {
  test('tells what it has found, and what is there now', () => {
    const { balances, counts } = record([OPENING, bring('goods_receipt', 'salt', '2', '20', 1, 2)], count('oil', '9', 5));

    expect(shown(balances)).toEqual({ oil: '9 for 900' });
    expect(shownCounts(counts)).toEqual(['oil 10 -1 -100']);
  });

  test('that happened before another count changes what that one has found', () => {
    const { counts, warehouse } = record([OPENING, count('oil', '3', 9, 2)], count('oil', '6', 5));

    expect(shownCounts(counts)).toEqual(['oil 10 -4 -400', 'oil 6 -3 -300']);
    expect(shown(warehouse)).toEqual({ oil: '3 for 300' });
  });

  test.each<[string, readonly HistoryEntry[], RecordedCount]>([
    ['an item that nobody knows', [OPENING], count('salt', '1', 5)],
    ['an item that only the till has named', [OPENING, sell('salt', '1', 3)], count('salt', '0', 5)],
    ['a moment before the opening balance', [OPENING], count('oil', '1', 0)],
    ['a moment before the first delivery', [bring('goods_receipt', 'oil', '1', '1', 3, 1)], count('oil', '1', 2)],
  ])('is refused without an opening balance: %s', (_what, recorded, next) => {
    expect(recordMovements(recorded, [next])).toEqual({ refusal: 'no_opening_balance' });
  });

  test('is possible at the very moment of the opening balance, and for what a cooking has made', () => {
    expect(recordMovements([OPENING], [count('oil', '1', 1)]).refusal).toBeUndefined();
    expect(recordMovements([OPENING, cook('2', { oil: '1' }, 2, 2)], [count('sauce', '1', 3)]).refusal).toBeUndefined();
  });

  test('is possible for what only the kept state knows', () => {
    const start = { before: at(5).happenedAt, balances: new Map([['oil', { quantity: decimal('4'), cost: decimal('400') }]]) };

    expect(shownCounts(record([], count('oil', '5', 6), { start }).counts)).toEqual(['oil 4 1 100']);
    expect(recordMovements([], [count('salt', '5', 6)], { start })).toEqual({ refusal: 'no_opening_balance' });
  });

  test('is never refused because something is short afterwards', () => {
    const recorded = [OPENING, cook('8', { oil: '8' }, 9, 2)];

    expect(shown(record(recorded, count('oil', '5', 5)).warehouse)).toEqual({ oil: '-3 for -300', sauce: '8 for 800' });
  });
});

describe('other documents around a count', () => {
  test.each<[string, DocumentEntry, string | undefined]>([
    ['a delivery from before it', bring('goods_receipt', 'oil', '1', '100', 3), undefined],
    ['a delivery from before the opening balance', bring('goods_receipt', 'oil', '1', '100', 0), 'before_first_stocktake'],
    ['another opening balance', bring('stocktake', 'oil', '1', '100', 9), 'not_first_stocktake'],
  ])('%s', (_what, next, refusal) => {
    expect(recordMovements([OPENING, count('oil', '5', 5, 2)], [next]).refusal).toBe(refusal);
  });

  test.each([
    ['before it there is as much as there was then', 3, '10'],
    ['after it there is only what was found', 7, '2'],
    ['at the same moment the count has come first', 5, '2'],
  ])('a cooking: %s', (_what, minute, available) => {
    const recorded = [OPENING, count('oil', '2', 5, 2)];

    expect(recordMovements(recorded, [cook('1', { oil: available }, minute)]).refusal).toBeUndefined();
    const { shortages } = recordMovements(recorded, [cook('1', { oil: `${available}.001` }, minute)]);
    expect(shortages?.map((one) => one.available.toString())).toEqual([available]);
  });

  test('what was taken before the count is lacking, what was taken after it does not matter', () => {
    const recorded = [OPENING, sell('oil', '4', 4), count('oil', '3', 5, 2), sell('oil', '3', 6)];

    expect(recordMovements(recorded, [cook('1', { oil: '6.5' }, 3)]).shortages?.[0]?.available.toString()).toBe('6');
  });

  test('a cooking that two late documents have left short together does not stop the calculation, wherever it begins', () => {
    // 10 are there, 8 are cooked. Then somebody records late that only 1 was found, and later still that 9 were cooked before.
    const recorded = [OPENING, cook('8', { oil: '8' }, 6, 2), count('oil', '1', 5, 3)];
    const next = cook('9', { oil: '9' }, 3);

    const { warehouse } = record(recorded, next);

    expect(shown(warehouse), 'accepted: 10 are there up to the count').toEqual({ oil: '-7 for -700', sauce: '17 for 1700' });
    expect(shown(calculateWarehouse([...recorded, next], { distance: 1 }).balances)).toEqual(shown(warehouse));
    const [state] = calculateWarehouse([...recorded, next], { distance: 1 }).states.filter(({ before }) => before.getTime() === at(6).happenedAt.getTime());
    expect(shown(calculateWarehouse([cook('8', { oil: '8' }, 6, 2)], { start: state }).balances)).toEqual(shown(warehouse));
  });
});

test('another price of a delivery changes the money that is missing, and no quantity', () => {
  const recorded = [bring('goods_receipt', 'oil', '10', '100', 1, 1), count('oil', '9', 5, 2)];

  expect(shownCounts(calculateWarehouse(withPrices(recorded, 1, new Map([[1, decimal('200')]]))).counts)).toEqual(['oil 10 -1 -200']);
  expect(withPrices(recorded, 2, new Map([[1, decimal('200')]])), 'a count has no price').toEqual(recorded);
});

describe('a count takes and brings money to the last digit', () => {
  /** 3 for 200, an average without an end. The first sale of 1 takes 66.6666666667 and leaves 133.3333333333, the second one leaves 66.6666666666. */
  const THREE = [bring('goods_receipt', 'oil', '1', '100', 1, 1), bring('goods_receipt', 'oil', '2', '50', 1, 2)];
  const ONE_LEFT = [...THREE, sell('oil', '1', 2), sell('oil', '1', 3)];

  test('if nothing is left, exactly the money that was there is missing', () => {
    const { balances, counts } = record(ONE_LEFT, count('oil', '0', 5));

    expect(shownCounts(counts)).toEqual(['oil 1 -1 -66.6666666666']);
    expect(shown(balances)).toEqual({ oil: '0 for 0' });
  });

  test('only the surplus comes at the last average price, and the rest keeps its money', () => {
    const { balances, counts } = record(ONE_LEFT, count('oil', '1.5', 5));

    expect(shownCounts(counts)).toEqual(['oil 1 0.5 33.3333333333']);
    expect(shown(balances)).toEqual({ oil: '1.5 for 99.9999999999' });
  });

  test('a minus out of several sales is closed with exactly their money', () => {
    // Two times 66.6666666667 are lacking, and two at the average price would be 133.3333333333.
    const { balances, counts } = record([...THREE, sell('oil', '3', 2), sell('oil', '1', 3), sell('oil', '1', 4)], count('oil', '0', 5));

    expect(shownCounts(counts)).toEqual(['oil -2 2 133.3333333334']);
    expect(shown(balances)).toEqual({ oil: '0 for 0' });
  });
});

test('less than nothing cannot be counted', () => {
  expect(() => record([OPENING], count('oil', '-1', 5))).toThrow(/less than nothing/);
});
