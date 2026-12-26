import * as fc from 'fast-check';
import { expect, test } from 'vitest';

import {
  calculateWarehouse,
  type CountDifference,
  type Decimal,
  decimal,
  type DocumentEntry,
  type HistoryEntry,
  recordMovements,
  type RecordedSale,
  type StockBalance,
  sumOf,
  type WarehouseCalculation,
  type WarehouseState,
  withPrices,
} from './index.ts';

/*
 * Random warehouses that are counted every now and then, kept as the server keeps them: every change begins at the last
 * state before its moment. After every change the same has to come out as from the first document on, also what the counts
 * have found, no money may be lost or created, and what was recorded must never stop the calculation. Money and quantities
 * are added up in whole ten thousand millionths.
 */

const MOMENT = Date.parse('2026-12-26T09:00:00.000Z');
const LAST = Number.MAX_SAFE_INTEGER;
const PLACES = 10;
const SEEN_AT_LEAST = 20;
/** A busy machine of GitHub needs more than the five seconds of Vitest. */
const RANDOM_TIMEOUT_MS = 60_000;

const ITEMS = ['oil', 'garlic', 'sauce'] as const;
const momentOf = (minute: number) => new Date(MOMENT + minute * 60_000);

function withPoint(units: number, places: number): Decimal {
  const digits = String(units).padStart(places + 1, '0');
  return decimal(`${digits.slice(0, -places)}.${digits.slice(-places)}`);
}
function unitsOf(number: Decimal): bigint {
  const [, sign = '', whole = '', fraction = ''] = /^(-?)(\d+)(?:\.(\d+))?$/.exec(number.toString()) ?? [];
  return BigInt(`${sign}${whole}${fraction.padEnd(PLACES, '0')}`);
}

type Change =
  | { readonly what: 'document'; readonly create: (order: number) => DocumentEntry[] }
  | { readonly what: 'price'; readonly which: number; readonly price: Decimal }
  | { readonly what: 'sale'; readonly sale: RecordedSale };

// Few minutes: many things share one, and most of them are late.
const minute = fc.integer({ min: 0, max: 10 });
const price = fc.nat({ max: 99_999 }).map((kopecks) => withPoint(kopecks, 2));
const quantity = fc.integer({ min: 1, max: 9_000 }).map((thousandths) => withPoint(thousandths, 3));
const counted = fc.oneof(fc.constant(decimal('0')), quantity);
const taken = fc.nat({ max: 40_000 }).map((units) => withPoint(units * 1_777_777, PLACES));
const items = fc.uniqueArray(fc.constantFrom(...ITEMS), { minLength: 1 });

const delivery: fc.Arbitrary<Change> = fc.record({ when: minute, items, kind: fc.constantFrom('goods_receipt' as const, 'goods_receipt' as const, 'stocktake' as const), amounts: fc.array(fc.tuple(quantity, price), { minLength: 3, maxLength: 3 }) }).map(({ when, items: brought, kind, amounts }) => ({
  what: 'document',
  create: (recordingOrder) =>
    brought.map((stockItemId, index) => {
      const [amount, paid] = amounts[index] ?? [decimal('1'), decimal('1')];
      return { kind, stockItemId, quantity: amount, price: paid, happenedAt: momentOf(when), recordingOrder, lineNumber: index + 1 };
    }),
}));
const cooking: fc.Arbitrary<Change> = fc.record({ when: minute, made: quantity, oil: taken, garlic: taken }).map(({ when, made, oil, garlic }) => ({
  what: 'document',
  create: (recordingOrder) => [
    { kind: 'cooking', stockItemId: 'sauce', quantity: made, ingredients: [{ stockItemId: 'oil', quantity: oil }, { stockItemId: 'garlic', quantity: garlic }], happenedAt: momentOf(when), recordingOrder, lineNumber: 1 },
  ],
}));
const count: fc.Arbitrary<Change> = fc.record({ when: minute, items, amounts: fc.array(counted, { minLength: 3, maxLength: 3 }) }).map(({ when, items: found, amounts }) => ({
  what: 'document',
  create: (recordingOrder) =>
    found.map((stockItemId, index) => ({ kind: 'stock_count', stockItemId, quantity: amounts[index] ?? decimal('0'), happenedAt: momentOf(when), recordingOrder, lineNumber: index + 1 })),
}));
const sale: fc.Arbitrary<Change> = fc.record({ when: minute, dishCode: fc.constantFrom('1', '2', '3', '4'), items, amounts: fc.array(taken, { minLength: 3, maxLength: 3 }) }).map(({ when, dishCode, items: sold, amounts }) => ({
  what: 'sale',
  sale: { kind: 'sale', happenedAt: momentOf(when), tillShiftId: 'a', dishCode, ingredients: sold.map((stockItemId, index) => ({ stockItemId, quantity: amounts[index] ?? decimal('0') })) },
}));
const changes = fc.array(
  fc.oneof(
    { weight: 3, arbitrary: delivery },
    { weight: 3, arbitrary: cooking },
    { weight: 4, arbitrary: count },
    { weight: 4, arbitrary: sale },
    { weight: 1, arbitrary: fc.record({ what: fc.constant('price' as const), which: fc.nat(), price }) },
  ),
  { minLength: 20, maxLength: 50 },
);

/** Every digit, also of what only the next sale will ask for. A number does not show its digits to `toEqual`. */
function shown(balances: ReadonlyMap<string, StockBalance>): Record<string, string> {
  return Object.fromEntries([...balances].map(([item, balance]) => [item, JSON.stringify([balance.quantity, balance.cost, balance.lastPrice?.quantity, balance.lastPrice?.cost, balance.priceOfNothing])]));
}
const shownStates = (states: readonly WarehouseState[]) => states.map(({ before, balances }) => [before.toISOString(), shown(balances)]);
function shownFindings(counts: WarehouseCalculation['counts'], since: Date | undefined): string[] {
  const show = ({ bookQuantity, quantityDifference, costDifference }: CountDifference) => JSON.stringify([bookQuantity, quantityDifference, costDifference]);
  return [...counts].filter(([{ happenedAt }]) => !since || happenedAt >= since).map(([line, found]) => `${line.recordingOrder} ${line.lineNumber} ${show(found)}`);
}

/** Everything brought in and what the counts have found = cost of the stock + what the sales have taken + differences. */
function expectNoMoneyLost(entries: readonly HistoryEntry[], { balances, sales, counts, difference }: WarehouseCalculation): void {
  const brought = entries.flatMap((entry) => ('price' in entry ? [entry.quantity.times(entry.price)] : []));
  const found = [...counts.values()].map(({ costDifference }) => costDifference);
  const sold = [...sales.values()].flatMap(({ ofIngredients }) => ofIngredients.filter((cost) => cost !== undefined));
  expect(unitsOf(sumOf([...[...balances.values()].map(({ cost }) => cost), ...sold, difference]))).toBe(unitsOf(sumOf([...brought, ...found])));
}

/** What a person is told does not depend on where the calculation began. */
function expectSameRefusal(result: ReturnType<typeof recordMovements>, anew: ReturnType<typeof recordMovements>): void {
  expect([result.refusal, JSON.stringify(result.shortages)]).toEqual([anew.refusal, JSON.stringify(anew.shortages)]);
}

test('random counts among documents, sales and corrections: from kept states exactly the same as from the first document', { timeout: RANDOM_TIMEOUT_MS }, async () => {
  const seen = { counted: 0, no_opening_balance: 0, shortage: 0, surplus: 0, 'from below zero': 0, 'began at a state': 0, 'cooking after a count': 0 };
  await fc.assert(
    fc.property(changes, fc.integer({ min: 1, max: 6 }), (all, distance) => {
      let entries: readonly HistoryEntry[] = [];
      let states: readonly WarehouseState[] = [];
      for (const [index, change] of all.entries()) {
        let next = entries;
        let from: Date;
        if (change.what === 'document') {
          const [first] = change.create(LAST);
          if (!first) continue;
          from = first.happenedAt;
          const start = states.findLast(({ before }) => before <= from);
          const since = entries.filter(({ happenedAt }) => !start || happenedAt >= start.before);
          const result = recordMovements(since, change.create(LAST), { start, distance });
          expectSameRefusal(result, recordMovements(entries, change.create(LAST)));
          if (result.refusal !== undefined) {
            seen.no_opening_balance += Number(result.refusal === 'no_opening_balance');
            continue;
          }
          seen.counted += Number(first.kind === 'stock_count');
          seen['began at a state'] += Number(first.kind === 'stock_count' && start !== undefined);
          seen['cooking after a count'] += Number(first.kind === 'cooking' && entries.some(({ kind }) => kind === 'stock_count'));
          next = [...entries, ...change.create(index + 1)];
        } else if (change.what === 'sale') {
          const { happenedAt, dishCode } = change.sale;
          if (entries.some((entry) => entry.kind === 'sale' && entry.dishCode === dishCode && entry.happenedAt.getTime() === happenedAt.getTime())) continue;
          next = [...entries, change.sale];
          from = happenedAt;
        } else {
          const priced = entries.flatMap((entry) => ('price' in entry ? [entry] : []));
          const corrected = priced[change.which % priced.length];
          if (!corrected) continue;
          next = withPrices(entries, corrected.recordingOrder, new Map([[corrected.lineNumber, change.price]]));
          from = corrected.happenedAt;
        }

        const start = states.findLast(({ before }) => before <= from);
        const kept = calculateWarehouse(next.filter(({ happenedAt }) => !start || happenedAt >= start.before), { start, distance });
        const anew = calculateWarehouse(next, { distance });
        expect(shown(kept.balances)).toEqual(shown(anew.balances));
        expect(shownFindings(kept.counts, undefined)).toEqual(shownFindings(anew.counts, start?.before));
        const keptStates = [...states.filter(({ before }) => start && before <= start.before), ...kept.states];
        expect(shownStates(keptStates)).toEqual(shownStates(anew.states));
        expectNoMoneyLost(next, anew);
        for (const [line, { bookQuantity, quantityDifference, costDifference }] of anew.counts) {
          expect(unitsOf(bookQuantity) + unitsOf(quantityDifference)).toBe(unitsOf(line.quantity));
          const isShortage = unitsOf(quantityDifference) < 0n;
          expect(isShortage ? unitsOf(costDifference) <= 0n : unitsOf(costDifference) >= 0n, 'the money has the sign of the quantity').toBe(true);
          seen.shortage += Number(isShortage);
          seen.surplus += Number(unitsOf(quantityDifference) > 0n);
          seen['from below zero'] += Number(unitsOf(bookQuantity) < 0n);
        }
        [entries, states] = [next, keptStates];
      }
    }),
    { numRuns: 120 },
  );
  // Every run has other documents, so the limit is far below what usually comes.
  expect(Object.entries(seen).filter(([, times]) => times < SEEN_AT_LEAST)).toEqual([]);
});
