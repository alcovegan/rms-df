import * as fc from 'fast-check';
import { describe, expect, test } from 'vitest';

import { calculateStock, decimal, type RecordedCooking, type RecordedMovement, recordMovements, type StockBalance, type WarehouseEntry, withPrices } from './index.ts';

const MOMENT = Date.parse('2026-12-25T09:00:00.000Z');
const MINUTE = 60_000;
/** As the server does it: a document gets its place in the order when it is written. */
const LAST = Number.MAX_SAFE_INTEGER;

function at(minute: number, recordingOrder = LAST) {
  return { happenedAt: new Date(MOMENT + minute * MINUTE), recordingOrder, lineNumber: 1 };
}
function bring(kind: RecordedMovement['kind'], stockItemId: string, quantity: string, price: string, minute: number, order?: number): RecordedMovement {
  return { kind, stockItemId, quantity: decimal(quantity), price: decimal(price), ...at(minute, order) };
}
function cook(stockItemId: string, quantity: string, taken: Readonly<Record<string, string>>, minute: number, order?: number): RecordedCooking {
  const ingredients = Object.entries(taken).map(([item, amount]) => ({ stockItemId: item, quantity: decimal(amount) }));
  return { kind: 'cooking', stockItemId, quantity: decimal(quantity), ingredients, ...at(minute, order) };
}
function shown(balances: ReadonlyMap<string, StockBalance> | undefined): Record<string, string> {
  return Object.fromEntries([...(balances ?? [])].map(([item, { quantity, cost }]) => [item, `${quantity.toString()} for ${cost.toString()}`]));
}

describe('a cooking', () => {
  const OIL = bring('goods_receipt', 'oil', '10', '100', 0, 1);

  test('takes its ingredients with their money, and tells how much that was', () => {
    const { balances, cost } = recordMovementsOrThrow([OIL, bring('goods_receipt', 'salt', '1', '50', 0, 2)], [cook('sauce', '2', { oil: '3' }, 5)]);

    expect(cost.toString()).toBe('300');
    expect(shown(balances), 'only the items of the document').toEqual({ oil: '7 for 700', sauce: '2 for 300' });
  });

  test('is refused with everything that is lacking, a preparation and unknown goods too', () => {
    const { refusal, shortages } = recordMovements([OIL], [cook('sauce', '1', { oil: '10.5', salt: '0.1', 'garlic oil': '1' }, 5)]);

    expect(refusal).toBe('not_enough');
    expect(shortages?.map(({ stockItemId, needed, available }) => `${stockItemId} ${needed.toString()} of ${available.toString()}`)).toEqual([
      'oil 10.5 of 10',
      'salt 0.1 of 0',
      'garlic oil 1 of 0',
    ]);
  });

  test.each([
    ['before another one', 2, '3'],
    ['at the same moment as the other one, so after it', 5, '3'],
    ['after the next delivery', 9, '23'],
  ])('may take only what nobody has used since: %s', (_what, minute, available) => {
    const recorded = [OIL, cook('sauce', '1', { oil: '7' }, 5, 2), bring('goods_receipt', 'oil', '20', '130', 9, 3)];

    expect(recordMovements(recorded, [cook('other', '1', { oil: available }, minute)]).refusal).toBeUndefined();
    const { shortages } = recordMovements(recorded, [cook('other', '1', { oil: `${available}.001` }, minute)]);
    expect(shortages?.[0]?.available.toString()).toBe(available);
  });

  test('may take the last of something, and nothing of what has never been there', () => {
    expect(shown(recordMovements([OIL], [cook('sauce', '1', { oil: '10', salt: '0' }, 5)]).balances)).toEqual({
      oil: '0 for 0',
      salt: '0 for 0',
      sauce: '1 for 1000',
    });
  });

  test.each<[string, WarehouseEntry]>([
    ['an ingredient', bring('stocktake', 'oil', '5', '100', 10, 1)],
    ['the preparation', bring('stocktake', 'sauce', '5', '100', 10, 1)],
  ])('is refused before the opening balance of %s', (_what, opening) => {
    const oil = bring('goods_receipt', 'oil', '5', '100', opening.stockItemId === 'oil' ? 11 : 0, 2);

    expect(recordMovements([opening, oil], [cook('sauce', '1', { oil: '9' }, 9)]).refusal, 'and not for the lack of oil').toBe('before_first_stocktake');
  });

  test('leaves no room for an opening balance of anything in it', () => {
    const recorded = [OIL, cook('sauce', '1', { oil: '1', salt: '0' }, 5, 2)];

    for (const item of ['sauce', 'salt']) {
      expect(recordMovements(recorded, [bring('stocktake', item, '1', '1', 9)])).toEqual({ refusal: 'not_first_stocktake' });
    }
  });
});

function recordMovementsOrThrow(recorded: readonly WarehouseEntry[], next: readonly WarehouseEntry[]) {
  const result = recordMovements(recorded, next);
  if (result.refusal !== undefined) throw new Error(result.refusal);
  return result;
}

test('a late delivery changes what was made since, and the document itself has only its own items', () => {
  const recorded = [bring('goods_receipt', 'oil', '2', '100', 0, 1), cook('sauce', '1', { oil: '1' }, 5, 2), cook('dressing', '1', { sauce: '1' }, 6, 3)];
  const { balances, warehouse } = recordMovementsOrThrow(recorded, [bring('goods_receipt', 'oil', '2', '200', 1)]);

  expect(shown(balances)).toEqual({ oil: '3 for 450' });
  expect(shown(warehouse)).toEqual({ oil: '3 for 450', sauce: '0 for 0', dressing: '1 for 150' });
});

test('another price of one line goes through everything that was made of it', () => {
  const recorded = [
    { ...bring('goods_receipt', 'oil', '1', '100', 0, 1) },
    { ...bring('goods_receipt', 'oil', '1', '200', 0, 1), lineNumber: 2 },
    bring('goods_receipt', 'oil', '2', '150', 0, 2),
    cook('sauce', '1', { oil: '2' }, 5, 3),
  ];

  const corrected = withPrices(recorded, 1, new Map([[2, decimal('400')]]));

  expect(shown(calculateStock(corrected))).toEqual({ oil: '2 for 400', sauce: '1 for 400' });
  expect(shown(calculateStock(recorded)), 'the recorded ones stay as they were').toEqual({ oil: '2 for 300', sauce: '1 for 300' });
});

/*
 * Random warehouses. Whether something is lacking is counted in whole ten thousand millionths, without the decimal
 * library and without looking at the money.
 */

const GOODS = ['oil', 'garlic', 'egg'] as const;
const INGREDIENTS: Readonly<Record<string, readonly string[]>> = { inner: ['oil', 'garlic'], outer: ['inner', 'egg', 'oil'] };
const PLACES = 10;
const SEEN_AT_LEAST = 30;

const taken = fc.bigInt({ min: 0n, max: 3n * 10n ** 10n });
function withPoint(units: bigint, places: number): string {
  const digits = String(units).padStart(places + 1, '0');
  return `${digits.slice(0, -places)}.${digits.slice(-places)}`;
}

type RandomDocument = (order: number) => WarehouseEntry[];
// Few minutes on purpose: many documents happen at the same moment.
const minute = fc.integer({ min: 0, max: 3 });
const price = fc.bigInt({ min: 0n, max: 999_999n }).map((kopecks) => withPoint(kopecks, 2));
const delivered = fc.bigInt({ min: 1n, max: 40_000n }).map((thousandths) => withPoint(thousandths, 3));

const delivery: fc.Arbitrary<RandomDocument> = fc
  .record({ minute, kind: fc.constantFrom('goods_receipt' as const, 'goods_receipt' as const, 'stocktake' as const), lines: fc.uniqueArray(fc.record({ item: fc.constantFrom(...GOODS, 'inner'), quantity: delivered, price }), { minLength: 1, maxLength: 4, selector: ({ item }) => item }) })
  .map(({ minute: when, kind, lines }) => (order) => lines.map(({ item, quantity, price: paid }, index) => ({ ...bring(kind, item, quantity, paid, when, order), lineNumber: index + 1 })));
const cooking: fc.Arbitrary<RandomDocument> = fc
  .record({ minute, item: fc.constantFrom('inner', 'inner', 'outer'), made: delivered, amounts: fc.tuple(taken, taken, taken) })
  .map(({ minute: when, item, made, amounts }) => (order) => {
    const names = INGREDIENTS[item] ?? [];
    return [cook(item, made, Object.fromEntries(names.map((name, index) => [name, withPoint(amounts[index] ?? 0n, PLACES)])), when, order)];
  });
const documents = fc.array(fc.oneof({ weight: 2, arbitrary: delivery }, { weight: 3, arbitrary: cooking }), { maxLength: 20 });

function unitsOf(text: string): bigint {
  const [whole = '', fraction = ''] = text.split('.');
  return BigInt(whole + fraction.padEnd(PLACES, '0'));
}

/** Whether every ingredient is there at every step. */
function isPossible(entries: readonly WarehouseEntry[]): boolean {
  const quantities = new Map<string, bigint>();
  const add = (item: string, units: bigint) => {
    const after = (quantities.get(item) ?? 0n) + units;
    quantities.set(item, after);
    return after >= 0n;
  };
  const inOrder = entries.toSorted((one, other) => one.happenedAt.getTime() - other.happenedAt.getTime() || one.recordingOrder - other.recordingOrder);
  return inOrder.every((entry) => {
    const isEnough = entry.kind !== 'cooking' || entry.ingredients.map(({ stockItemId, quantity }) => add(stockItemId, -unitsOf(quantity.toString()))).every(Boolean);
    add(entry.stockItemId, unitsOf(entry.quantity.toString()));
    return isEnough;
  });
}

test('random documents: one by one is the same as all anew, no money is lost, and nothing is ever below zero', async () => {
  const seen = { recorded: 0, lacking: 0 };
  await fc.assert(
    fc.property(documents, (all) => {
      const entries: WarehouseEntry[] = [];
      let stored = new Map<string, StockBalance>();
      for (const [index, create] of all.entries()) {
        const next = create(index + 1);
        const result = recordMovements(entries, next);
        const isLacking = !isPossible([...entries, ...next]);
        if (result.refusal === 'before_first_stocktake' || result.refusal === 'not_first_stocktake') continue;
        expect(result.refusal === 'not_enough').toBe(isLacking);
        if (result.refusal !== undefined) {
          seen.lacking += 1;
          continue;
        }
        seen.recorded += Number(next[0]?.kind === 'cooking');
        entries.push(...next);
        stored = result.warehouse;

        const brought = entries.flatMap((entry) => (entry.kind === 'cooking' ? [] : [unitsOf(entry.quantity.toString()) * unitsOf(entry.price.toString())]));
        const costs = [...stored.values()].map(({ cost }) => unitsOf(cost.toString()));
        expect(costs.reduce((sum, cost) => sum + cost, 0n) * 10n ** BigInt(PLACES)).toBe(brought.reduce((sum, cost) => sum + cost, 0n));
        for (const { quantity, cost } of stored.values()) {
          expect(decimal('0').isMoreThan(quantity)).toBe(false);
          expect(decimal('0').isMoreThan(cost)).toBe(false);
          expect(quantity.isMoreThan('0') || !cost.isMoreThan('0'), 'nothing costs nothing').toBe(true);
        }
      }
      // The database returns the rows in any order.
      expect(shown(calculateStock(entries.toReversed()))).toEqual(shown(stored));
    }),
    { numRuns: 300 },
  );
  // Every run has other documents, so the limits are far below what usually comes.
  expect(seen.recorded, 'the random documents really cook').toBeGreaterThan(SEEN_AT_LEAST);
  expect(seen.lacking).toBeGreaterThan(SEEN_AT_LEAST);
});
