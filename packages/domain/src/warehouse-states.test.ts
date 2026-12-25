import * as fc from 'fast-check';
import { describe, expect, test } from 'vitest';

import {
  calculateStock,
  calculateWarehouse,
  type Decimal,
  decimal,
  type RecordedCooking,
  type RecordedMovement,
  recordMovements,
  type StockBalance,
  type WarehouseEntry,
  type WarehouseState,
  withPrices,
} from './index.ts';

const MOMENT = Date.parse('2026-12-25T09:00:00.000Z');
const MINUTE = 60_000;

function at(minute: number, recordingOrder: number) {
  return { happenedAt: new Date(MOMENT + minute * MINUTE), recordingOrder, lineNumber: 1 };
}
function bring(stockItemId: string, quantity: string, price: string, minute: number, order: number, kind: RecordedMovement['kind'] = 'goods_receipt'): RecordedMovement {
  return { kind, stockItemId, quantity: decimal(quantity), price: decimal(price), ...at(minute, order) };
}
function cook(stockItemId: string, quantity: string, taken: Readonly<Record<string, string>>, minute: number, order: number): RecordedCooking {
  const ingredients = Object.entries(taken).map(([item, amount]) => ({ stockItemId: item, quantity: decimal(amount) }));
  return { kind: 'cooking', stockItemId, quantity: decimal(quantity), ingredients, ...at(minute, order) };
}
function shown(balances: ReadonlyMap<string, StockBalance>): Record<string, string> {
  return Object.fromEntries([...balances].map(([item, { quantity, cost }]) => [item, `${quantity.toString()} for ${cost.toString()}`]));
}
function shownStates(states: readonly WarehouseState[]): [minute: number, balances: Record<string, string>][] {
  return states.map(({ before, balances }) => [(before.getTime() - MOMENT) / MINUTE, shown(balances)]);
}

describe('states kept on the way', () => {
  const ENTRIES = [
    bring('oil', '3', '100', 0, 1),
    cook('sauce', '1', { oil: '1', salt: '0' }, 5, 2),
    bring('oil', '2', '130', 7, 3),
    bring('oil', '1', '10', 7, 4),
    bring('egg', '1', '10', 9, 5),
  ];

  test('there is one before the next moment as soon as enough has happened', () => {
    const { balances, states } = calculateWarehouse(ENTRIES, { distance: 2 });

    expect(shownStates(states), 'none stands between the two deliveries of the same moment').toEqual([
      [7, { oil: '2 for 200', salt: '0 for 0', sauce: '1 for 100' }],
      [9, { oil: '5 for 470', salt: '0 for 0', sauce: '1 for 100' }],
    ]);
    expect(shown(balances)).toEqual({ oil: '5 for 470', salt: '0 for 0', sauce: '1 for 100', egg: '1 for 10' });
  });
});

describe('a document that is recorded without what happened before the state', () => {
  const start: WarehouseState = {
    before: new Date(MOMENT),
    balances: new Map([
      ['oil', { quantity: decimal('3'), cost: decimal('100') }],
      ['salt', { quantity: decimal('0'), cost: decimal('0') }],
    ]),
  };
  const LATER = [bring('oil', '1', '20', 10, 7), cook('sauce', '1', { oil: '2' }, 20, 8)];

  test('goes on with the money of the state', () => {
    const result = recordMovements(LATER, [cook('sauce', '1', { oil: '1' }, 0, 9)], { start, distance: 2 });

    // One of three litres takes 33.3333333333, later two of three take 57.7777777778 of the 86.6666666667 that are there then.
    expect(result.refusal === undefined && shown(result.warehouse)).toEqual({ oil: '1 for 28.8888888889', salt: '0 for 0', sauce: '2 for 91.1111111111' });
    expect(result.refusal === undefined && shownStates(result.states)).toEqual([[20, { oil: '3 for 86.6666666667', salt: '0 for 0', sauce: '1 for 33.3333333333' }]]);
  });

  test('may take what is left over from the state, and no more', () => {
    const attempt = (oil: string) => recordMovements(LATER, [cook('sauce', '1', { oil }, 5, 9)], { start });

    expect(attempt('2').refusal).toBeUndefined();
    expect(attempt('2.001').shortages?.map(({ available }) => available.toString())).toEqual(['2']);
  });

  test.each(['oil', 'salt'])('is no opening balance of what the state knows: %s', (item) => {
    expect(recordMovements([], [bring(item, '1', '1', 30, 9, 'stocktake')], { start })).toEqual({ refusal: 'not_first_stocktake' });
  });

  test('is refused before an opening balance that came after the state', () => {
    expect(recordMovements([bring('egg', '1', '1', 30, 7, 'stocktake')], [bring('egg', '1', '1', 29, 9)], { start }).refusal).toBe('before_first_stocktake');
  });

  test('cannot be older than the state: that would be counted without what came in between', () => {
    for (const older of [bring('oil', '1', '1', -1, 9), cook('sauce', '1', { oil: '9' }, -1, 9)]) {
      expect(() => recordMovements([], [older], { start })).toThrow(/older than the state/);
      expect(() => calculateWarehouse([bring('oil', '9', '1', 3, 10), older], { start })).toThrow(/older than the state/);
    }
  });
});

/*
 * Random warehouses, kept as the server keeps them: every change begins at the last state before its moment, and the
 * states after that one are replaced. The same documents calculated from the first one on are the measure for everything.
 */

// Many of them are rare, so some still get their opening balance late.
const GOODS = ['oil', 'garlic', 'egg', 'salt', 'flour', 'basil', 'thyme', 'capers', 'olives'] as const;
const INGREDIENTS: Readonly<Record<string, readonly string[]>> = { inner: ['oil', 'garlic'], outer: ['inner', 'egg', 'oil'], last: ['outer', 'inner'] };
const LAST = Number.MAX_SAFE_INTEGER;
const SEEN_AT_LEAST = 10;

function withPoint(units: number, places: number): string {
  const digits = String(units).padStart(places + 1, '0');
  return `${digits.slice(0, -places)}.${digits.slice(-places)}`;
}

type Change =
  | { readonly what: 'document'; readonly create: (order: number) => WarehouseEntry[] }
  | { readonly what: 'correction'; readonly which: number; readonly price: Decimal };

// Few minutes for so many documents: some happen at the same moment, and most are late.
const minute = fc.integer({ min: 0, max: 12 });
const price = fc.nat({ max: 999_999 }).map((kopecks) => decimal(withPoint(kopecks, 2)));
const delivered = fc.integer({ min: 1, max: 40_000 }).map((thousandths) => withPoint(thousandths, 3));
const taken = fc.nat({ max: 30_000 }).map((units) => withPoint(units * 77_777, 10));
const delivery: fc.Arbitrary<Change> = fc
  .record({
    when: minute,
    kind: fc.constantFrom('goods_receipt' as const, 'goods_receipt' as const, 'goods_receipt' as const, 'stocktake' as const),
    lines: fc.uniqueArray(fc.record({ item: fc.constantFrom('oil', 'garlic', 'egg', 'inner', 'oil', 'garlic', 'egg', 'inner', ...GOODS), quantity: delivered, paid: price }), { minLength: 1, maxLength: 3, selector: ({ item }) => item }),
  })
  .map(({ when, kind, lines }) => ({
    what: 'document',
    create: (order) => lines.map(({ item, quantity, paid }, index) => ({ ...bring(item, quantity, '0', when, order, kind), price: paid, lineNumber: index + 1 })),
  }));
const cooking: fc.Arbitrary<Change> = fc
  .record({ when: minute, item: fc.constantFrom('inner', 'outer', 'last'), made: delivered, amounts: fc.array(taken, { minLength: 3, maxLength: 3 }) })
  .map(({ when, item, made, amounts }) => ({
    what: 'document',
    create: (order) => [cook(item, made, Object.fromEntries((INGREDIENTS[item] ?? []).map((name, index) => [name, amounts[index] ?? '0'])), when, order)],
  }));
const correction: fc.Arbitrary<Change> = fc.record({ what: fc.constant('correction' as const), which: fc.nat(), price });
const changes = fc.array(fc.oneof({ weight: 5, arbitrary: delivery }, { weight: 5, arbitrary: cooking }, { weight: 2, arbitrary: correction }), {
  minLength: 20,
  maxLength: 60,
});

interface Warehouse {
  readonly entries: readonly WarehouseEntry[];
  readonly states: readonly WarehouseState[];
  readonly balances: ReadonlyMap<string, StockBalance>;
}

interface Outcome {
  /** The answer from a kept state and the one from the first document. */
  readonly told: unknown;
  readonly anew: unknown;
  readonly after: Warehouse;
}

/** Everything that somebody is told. As text: a number does not show its digits to `toEqual`. */
function describeResult(result: ReturnType<typeof recordMovements>): unknown {
  if (result.refusal !== undefined) return JSON.stringify(result);
  return { balances: shown(result.balances), warehouse: shown(result.warehouse), cost: result.cost.toString() };
}

/** The last state that may stay, and what has happened since. */
function historyOf({ entries, states }: Warehouse, moment: Date) {
  const start = states.findLast(({ before }) => before <= moment);
  return { start, since: entries.filter(({ happenedAt }) => !start || happenedAt >= start.before) };
}

function replaceStates(states: readonly WarehouseState[], start: WarehouseState | undefined, next: readonly WarehouseState[]): WarehouseState[] {
  return [...states.filter(({ before }) => start && before <= start.before), ...next];
}

function recordDocument(warehouse: Warehouse, create: (order: number) => WarehouseEntry[], moment: Date, order: number, distance: number): Outcome {
  const { start, since } = historyOf(warehouse, moment);
  const result = recordMovements(since, create(LAST), { start, distance });
  const answers = { told: describeResult(result), anew: describeResult(recordMovements(warehouse.entries, create(LAST))) };
  if (result.refusal !== undefined) return { ...answers, after: warehouse };
  const entries = [...warehouse.entries, ...create(order)];
  return { ...answers, after: { entries, balances: result.warehouse, states: replaceStates(warehouse.states, start, result.states) } };
}

function correctPrice(warehouse: Warehouse, { recordingOrder, lineNumber, happenedAt }: WarehouseEntry, paid: Decimal, distance: number): Outcome {
  const { start, since } = historyOf(warehouse, happenedAt);
  const prices = new Map([[lineNumber, paid]]);
  const { balances, states } = calculateWarehouse(withPrices(since, recordingOrder, prices), { start, distance });
  const entries = withPrices(warehouse.entries, recordingOrder, prices);
  return {
    told: shown(balances),
    anew: shown(calculateStock(entries)),
    after: { entries, balances, states: replaceStates(warehouse.states, start, states) },
  };
}

/** Two hundred warehouses. A busy machine of GitHub needs more than the five seconds of Vitest. */
const RANDOM_TIMEOUT_MS = 60_000;

test('random warehouses: what begins at a kept state is to the last digit what begins at the first document', { timeout: RANDOM_TIMEOUT_MS }, async () => {
  const seen = { documents: 0, corrections: 0, not_enough: 0, not_first_stocktake: 0, before_first_stocktake: 0 };
  await fc.assert(
    fc.property(changes, fc.integer({ min: 1, max: 8 }), (all, distance) => {
      let warehouse: Warehouse = { entries: [], states: [], balances: new Map() };
      for (const [index, change] of all.entries()) {
        const priced = warehouse.entries.filter(({ kind }) => kind !== 'cooking');
        const changed = change.what === 'document' ? change.create(LAST)[0] : priced[change.which % priced.length];
        if (!changed) continue;
        const { told, anew, after }: Outcome =
          change.what === 'document'
            ? recordDocument(warehouse, change.create, changed.happenedAt, index + 1, distance)
            : correctPrice(warehouse, changed, change.price, distance);

        expect(told).toEqual(anew);
        expect(shown(after.balances)).toEqual(shown(calculateStock(after.entries)));
        // The same ones as `pnpm stock:recalculate` makes.
        expect(shownStates(after.states)).toEqual(shownStates(calculateWarehouse(after.entries, { distance }).states));

        if (historyOf(warehouse, changed.happenedAt).start) {
          const refusal = (['not_enough', 'not_first_stocktake', 'before_first_stocktake'] as const).find((one) => typeof told === 'string' && told.includes(one));
          seen[refusal ?? (change.what === 'document' ? 'documents' : 'corrections')] += 1;
        }
        warehouse = after;
      }
    }),
    { numRuns: 200 },
  );
  // Only what has begun at a state. Every run has other documents, so the limit is far below what usually comes.
  expect(Object.entries(seen).filter(([, times]) => times < SEEN_AT_LEAST)).toEqual([]);
});
