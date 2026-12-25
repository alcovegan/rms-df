import * as fc from 'fast-check';
import { expect, test } from 'vitest';

import {
  averagePriceOf,
  calculateWarehouse,
  type Decimal,
  decimal,
  type LedgerEntry,
  type RecordedCooking,
  type RecordedMovement,
  type RecordedSale,
  recordMovements,
  type StockBalance,
  sumOf,
  type WarehouseCalculation,
  type WarehouseEntry,
  type WarehouseState,
  withPrices,
} from './index.ts';

/*
 * Random warehouses that sell more than they have every now and then. They are kept as the server keeps them: every change
 * begins at the last state before its moment. Three things are looked at after every change: the same comes out as from the
 * first document on, no money is lost or created, and a document of a person is refused only for the reasons it may be.
 */

const MOMENT = Date.parse('2026-12-25T09:00:00.000Z');
const MINUTE = 60_000;
const LAST = Number.MAX_SAFE_INTEGER;
const PLACES = 10;
const SEEN_AT_LEAST = 10;

const GOODS = ['oil', 'garlic', 'egg'] as const;
const PREPARATIONS: Readonly<Record<string, readonly string[]>> = { inner: ['oil', 'garlic'], outer: ['inner', 'egg', 'oil'] };
const ITEMS = [...GOODS, ...Object.keys(PREPARATIONS)];

function withPoint(units: number, places: number): Decimal {
  const digits = String(units).padStart(places + 1, '0');
  return decimal(`${digits.slice(0, -places)}.${digits.slice(-places)}`);
}
const momentOf = (minute: number) => new Date(MOMENT + minute * MINUTE);

type Change =
  | { readonly what: 'document'; readonly create: (order: number) => WarehouseEntry[] }
  | { readonly what: 'correction'; readonly which: number; readonly price: Decimal }
  | { readonly what: 'sale'; readonly sale: RecordedSale }
  /** The till has corrected its shift: the sale is gone, or it has happened at another moment. */
  | { readonly what: 'corrected sale'; readonly which: number; readonly minute: number | undefined };

// Few minutes: documents and sales often share one, and most of them are late.
const minute = fc.integer({ min: 0, max: 12 });
const price = fc.nat({ max: 99_999 }).map((kopecks) => withPoint(kopecks, 2));
const delivered = fc.integer({ min: 1, max: 9_000 }).map((thousandths) => withPoint(thousandths, 3));
const taken = fc.nat({ max: 40_000 }).map((units) => withPoint(units * 1_777_777, PLACES));

const delivery: fc.Arbitrary<Change> = fc
  .record({
    when: minute,
    kind: fc.constantFrom<RecordedMovement['kind'][]>('goods_receipt', 'goods_receipt', 'goods_receipt', 'stocktake'),
    lines: fc.uniqueArray(fc.record({ item: fc.constantFrom(...GOODS, 'inner'), quantity: delivered, paid: price, isNothing: fc.nat({ max: 3 }) }), { minLength: 1, maxLength: 3, selector: ({ item }) => item }),
  })
  .map(({ when, kind, lines }) => ({
    what: 'document',
    create: (recordingOrder) =>
      lines.map(({ item, quantity, paid, isNothing }, index) => ({
        kind,
        stockItemId: item,
        quantity: kind === 'stocktake' && isNothing === 0 ? decimal('0') : quantity,
        price: paid,
        happenedAt: momentOf(when),
        recordingOrder,
        lineNumber: index + 1,
      })),
  }));
const cooking: fc.Arbitrary<Change> = fc
  .record({ when: minute, item: fc.constantFrom('inner', 'inner', 'outer'), made: delivered, amounts: fc.array(taken, { minLength: 3, maxLength: 3 }) })
  .map(({ when, item, made, amounts }) => ({
    what: 'document',
    create: (recordingOrder): RecordedCooking[] => [
      {
        kind: 'cooking',
        stockItemId: item,
        quantity: made,
        ingredients: (PREPARATIONS[item] ?? []).map((stockItemId, index) => ({ stockItemId, quantity: amounts[index] ?? decimal('0') })),
        happenedAt: momentOf(when),
        recordingOrder,
        lineNumber: 1,
      },
    ],
  }));
const sale: fc.Arbitrary<Change> = fc
  .record({ when: minute, shift: fc.constantFrom('a', 'b'), dish: fc.constantFrom('1', '2', '3'), items: fc.uniqueArray(fc.constantFrom(...ITEMS), { maxLength: 3 }), amounts: fc.array(taken, { minLength: 3, maxLength: 3 }) })
  .map(({ when, shift, dish, items, amounts }) => ({
    what: 'sale',
    sale: {
      kind: 'sale',
      happenedAt: momentOf(when),
      tillShiftId: shift,
      dishCode: dish,
      ingredients: items.map((stockItemId, index) => ({ stockItemId, quantity: amounts[index] ?? decimal('0') })),
    },
  }));
const changes = fc.array(
  fc.oneof(
    { weight: 4, arbitrary: delivery },
    { weight: 4, arbitrary: cooking },
    { weight: 6, arbitrary: sale },
    { weight: 1, arbitrary: fc.record({ what: fc.constant('correction' as const), which: fc.nat(), price }) },
    { weight: 2, arbitrary: fc.record({ what: fc.constant('corrected sale' as const), which: fc.nat(), minute: fc.option(minute, { nil: undefined }) }) },
  ),
  { minLength: 20, maxLength: 60 },
);

/** Every digit, also of what only the next sale will ask for. A number does not show its digits to `toEqual`. */
function shown(balances: ReadonlyMap<string, StockBalance>): Record<string, string> {
  return Object.fromEntries(
    [...balances].map(([item, { quantity, cost, lastPrice, priceOfNothing }]) => [
      item,
      JSON.stringify([quantity, cost, lastPrice?.quantity, lastPrice?.cost, priceOfNothing]),
    ]),
  );
}
const shownStates = (states: readonly WarehouseState[]) => states.map(({ before, balances }) => [before.toISOString(), shown(balances)]);
const shownSales = (sales: WarehouseCalculation['sales'], since: Date | undefined) =>
  [...sales].filter(([{ happenedAt }]) => !since || happenedAt >= since).map(([sold, { ofIngredients, total }]) => JSON.stringify([sold, ofIngredients, total ?? null]));

const unitsOf = (number: Decimal): bigint => {
  const [, sign, whole, fraction = ''] = /^(-?)(\d+)(?:\.(\d+))?$/.exec(number.toString()) ?? [];
  return BigInt(`${sign}${whole}${fraction.padEnd(PLACES, '0')}`);
};

/** Everything brought in = cost of the stock + what the sales have taken + differences. */
function expectNoMoneyLost(entries: readonly LedgerEntry[], { balances, sales, difference }: WarehouseCalculation): void {
  const brought = entries.flatMap((entry) => (entry.kind === 'sale' || entry.kind === 'cooking' ? [] : [unitsOf(entry.quantity.times(entry.price))]));
  const stock = [...balances.values()].map(({ cost }) => unitsOf(cost));
  const sold = [...sales.values()].flatMap(({ ofIngredients }) => ofIngredients.flatMap((cost) => (cost ? [unitsOf(cost)] : [])));
  const sum = (all: readonly bigint[]) => all.reduce((total, one) => total + one, 0n);
  expect(sum(stock) + sum(sold) + unitsOf(difference)).toBe(sum(brought));
}

/** Quantities only, added up from the beginning: the smallest one from the cooking on, also with everything that was sold. */
function availableFrom(entries: readonly LedgerEntry[], item: string, { happenedAt }: WarehouseEntry): bigint {
  const rank = (entry: LedgerEntry): readonly number[] => [entry.happenedAt.getTime(), Number(entry.kind === 'sale'), entry.kind === 'sale' ? 0 : entry.recordingOrder];
  const inOrder = entries.toSorted((one, other) => rank(one).map((value, index) => value - (rank(other)[index] ?? 0)).find((apart) => apart !== 0) ?? 0);
  const isLater = (entry: LedgerEntry) => entry.happenedAt > happenedAt || (entry.kind === 'sale' && entry.happenedAt.getTime() === happenedAt.getTime());
  let quantity: bigint | undefined;
  let least: bigint | undefined;
  for (const entry of inOrder) {
    if (isLater(entry)) least ??= quantity ?? 0n;
    const takes = entry.kind === 'sale' || entry.kind === 'cooking' ? entry.ingredients.filter(({ stockItemId }) => stockItemId === item) : [];
    const brings = entry.kind !== 'sale' && entry.stockItemId === item ? unitsOf(entry.quantity) : undefined;
    if (brings === undefined && (takes.length === 0 || (entry.kind === 'sale' && quantity === undefined))) continue;
    quantity = (quantity ?? 0n) + (brings ?? 0n) - unitsOf(sumOf(takes.map((one) => one.quantity)));
    if (least !== undefined && quantity < least) least = quantity;
  }
  const available = least ?? quantity ?? 0n;
  return available > 0n ? available : 0n;
}

/** What a person is told does not depend on where the calculation began, and sales are only a reason for a shortage. */
function expectRightAnswer(result: ReturnType<typeof recordMovements>, entries: readonly LedgerEntry[], next: readonly WarehouseEntry[]): void {
  expect(result.refusal).toBe(recordMovements(entries, next).refusal);
  const told = result.shortages?.map(({ stockItemId, available }) => [stockItemId, unitsOf(available)]) ?? [];
  const lacking = next.flatMap((entry) => {
    if (entry.kind !== 'cooking' || result.refusal === 'before_first_stocktake') return [];
    const all = entry.ingredients.map(({ stockItemId, quantity }) => ({ stockItemId, needed: unitsOf(quantity), available: availableFrom(entries, stockItemId, entry) }));
    return all.filter(({ needed, available }) => needed > available).map(({ stockItemId, available }) => [stockItemId, available]);
  });
  expect(told).toEqual(lacking);
}

interface Warehouse {
  readonly entries: readonly LedgerEntry[];
  readonly states: readonly WarehouseState[];
}

/** More than a hundred warehouses. A busy machine of GitHub needs more than the five seconds of Vitest. */
const RANDOM_TIMEOUT_MS = 60_000;

test('random sales, documents and corrections: from kept states exactly the same as from the first document', { timeout: RANDOM_TIMEOUT_MS }, async () => {
  const seen = { recorded: 0, not_enough: 0, sold: 0, 'corrected sale': 0, 'below zero': 0, unknown: 0, difference: 0 };
  await fc.assert(
    fc.property(changes, fc.integer({ min: 1, max: 8 }), (all, distance) => {
      let warehouse: Warehouse = { entries: [], states: [] };
      for (const [index, change] of all.entries()) {
        const { entries, states } = warehouse;
        let next: readonly LedgerEntry[] = entries;
        let from: Date | undefined;
        if (change.what === 'document') {
          const [first] = change.create(LAST);
          if (!first) continue;
          const start = states.findLast(({ before }) => before <= first.happenedAt);
          const since = entries.filter(({ happenedAt }) => !start || happenedAt >= start.before);
          const result = recordMovements(since, change.create(LAST), { start, distance });
          expectRightAnswer(result, entries, change.create(LAST));
          if (result.refusal !== undefined) {
            seen.not_enough += Number(result.refusal === 'not_enough');
            continue;
          }
          seen.recorded += 1;
          next = [...entries, ...change.create(index + 1)];
          from = first.happenedAt;
        } else if (change.what === 'correction') {
          const priced = entries.flatMap((entry) => (entry.kind === 'sale' || entry.kind === 'cooking' ? [] : [entry]));
          const corrected = priced[change.which % priced.length];
          if (!corrected) continue;
          next = withPrices(entries, corrected.recordingOrder, new Map([[corrected.lineNumber, change.price]]));
          from = corrected.happenedAt;
        } else if (change.what === 'sale') {
          const { happenedAt, tillShiftId, dishCode } = change.sale;
          const isThere = entries.some((entry) => entry.kind === 'sale' && entry.happenedAt.getTime() === happenedAt.getTime() && entry.tillShiftId === tillShiftId && entry.dishCode === dishCode);
          if (isThere) continue;
          next = [...entries, change.sale];
          from = happenedAt;
          seen.sold += 1;
        } else {
          const sold = entries.filter((entry) => entry.kind === 'sale');
          const corrected = sold[change.which % sold.length];
          if (!corrected) continue;
          const moved = change.minute === undefined ? [] : [{ ...corrected, happenedAt: momentOf(change.minute), dishCode: `moved ${index}` }];
          next = [...entries.filter((entry) => entry !== corrected), ...moved];
          // A state right before the moment of a sale that is gone stands there for no reason any more, so it goes too.
          from = new Date(Math.min(corrected.happenedAt.getTime(), ...moved.map(({ happenedAt }) => happenedAt.getTime())) - 1);
          seen['corrected sale'] += 1;
        }

        const start = states.findLast(({ before }) => from && before <= from);
        const kept = calculateWarehouse(next.filter(({ happenedAt }) => !start || happenedAt >= start.before), { start, distance });
        const anew = calculateWarehouse(next, { distance });

        expect(shown(kept.balances)).toEqual(shown(anew.balances));
        expect(shownSales(kept.sales, undefined)).toEqual(shownSales(anew.sales, start?.before));
        const keptStates = [...states.filter(({ before }) => start && before <= start.before), ...kept.states];
        expect(shownStates(keptStates)).toEqual(shownStates(anew.states));
        expectNoMoneyLost(next, anew);
        warehouse = { entries: next, states: keptStates };
      }

      const { entries } = warehouse;
      const { balances, sales, difference } = calculateWarehouse(entries);
      // The database returns the rows in any order.
      const reversed = calculateWarehouse(entries.toReversed());
      expect(shown(reversed.balances)).toEqual(shown(balances));
      expect(reversed.difference.toString()).toBe(difference.toString());
      for (const balance of balances.values()) {
        const isBelow = decimal('0').isMoreThan(balance.quantity);
        seen['below zero'] += Number(isBelow);
        expect(isBelow && balance.cost.isMoreThan('0'), 'what is lacking is worth no less than nothing').toBe(false);
        expect(averagePriceOf(balance) === undefined).toBe(balance.quantity.toString() === '0');
      }
      seen.unknown += Number([...sales.values()].some(({ total }) => total === undefined));
      seen.difference += Number(difference.toString() !== '0');
    }),
    { numRuns: 120 },
  );
  // Every run has other documents, so the limit is far below what usually comes.
  expect(Object.entries(seen).filter(([, times]) => times < SEEN_AT_LEAST)).toEqual([]);
});
