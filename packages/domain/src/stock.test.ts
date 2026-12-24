import * as fc from 'fast-check';
import { describe, expect, test } from 'vitest';

import {
  averagePriceOf,
  calculateStock,
  calculations,
  decimal,
  recordMovements,
  type RecordedMovement,
  type StockBalance,
} from './index.ts';

const MOMENT = Date.parse('2026-12-24T09:00:00.000Z');
const MINUTE = 60_000;

/** `[kind, quantity, price, item, minute]`, recorded in the order of the list. */
type Fact = readonly [kind: RecordedMovement['kind'], quantity: string, price: string, item?: string, minute?: number];

function movementsOf(facts: readonly Fact[]): RecordedMovement[] {
  return facts.map(([kind, quantity, price, stockItemId = 'chicken', minute = 0], index) => ({
    kind,
    quantity: decimal(quantity),
    price: decimal(price),
    stockItemId,
    happenedAt: new Date(MOMENT + minute * MINUTE),
    recordingOrder: index + 1,
    lineNumber: 1,
  }));
}

function shown(balances: ReadonlyMap<string, StockBalance>): Record<string, string> {
  const entries = [...balances].map(([item, { quantity, cost }]): [string, string] => [item, `${quantity.toString()} for ${cost.toString()}`]);
  return Object.fromEntries(entries);
}

describe('stock-balance', () => {
  const calculate = (movements: unknown) => calculations['stock-balance']?.({ movements });
  const opening = { kind: 'stocktake', quantity: '5', price: '340' };
  const receipt = { kind: 'goods_receipt', quantity: '9.5', price: '360' };

  test('5 kg at 340 and a receipt of 9.5 kg at 360: the numbers of scenario S1', () => {
    expect(calculate([opening, receipt])).toEqual({ quantity: '14.5', cost: '5120', averagePrice: '353.10' });
  });

  test('an average price without an end is rounded only when it is shown', () => {
    const lines = [
      { kind: 'goods_receipt', quantity: '3', price: '10' },
      { kind: 'goods_receipt', quantity: '4', price: '10.01' },
    ];

    expect(calculate(lines)).toEqual({ quantity: '7', cost: '70.04', averagePrice: '10.01' });
  });

  test.each([[[]], [[{ ...opening, quantity: '0' }]]])('nothing in stock has no average price: %j', (movements) => {
    expect(calculate(movements)).toEqual({ quantity: '0', cost: '0', averagePrice: null });
  });

  test.each([
    ['an opening balance after a receipt', [receipt, opening], /first movement/],
    ['a second opening balance', [opening, opening], /first movement/],
    ['an unknown kind', [{ ...receipt, kind: 'gift' }], /"kind"/],
    ['a negative quantity', [{ ...receipt, quantity: '-1' }], /less than zero/],
    ['a negative price', [{ ...receipt, price: '-1' }], /less than zero/],
    ['a number instead of a text', [{ ...receipt, quantity: 9.5 }], /"quantity"/],
    ['no price', [{ kind: 'stocktake', quantity: '5' }], /"price"/],
    ['no list', undefined, /"movements"/],
  ])('refuses %s', (_what, movements, reason) => {
    expect(() => calculate(movements)).toThrow(reason);
  });
});

describe('what may be recorded', () => {
  const recorded = movementsOf([
    ['stocktake', '5', '340', 'chicken', 10],
    ['goods_receipt', '1', '250', 'cream', 10],
  ]);
  const attempt = (...facts: readonly Fact[]) => recordMovements(recorded, movementsOf(facts).map((movement) => ({ ...movement, recordingOrder: 9 })));

  test.each<[string, Fact]>([
    ['after an opening balance', ['stocktake', '3', '340', 'chicken', 20]],
    ['after a receipt', ['stocktake', '3', '250', 'cream', 20]],
    ['after a receipt, but it happened before', ['stocktake', '3', '250', 'cream', 0]],
  ])('no opening balance %s', (_what, fact) => {
    expect(attempt(['stocktake', '10', '12', 'egg', 20], fact)).toEqual({ refusal: 'not_first_stocktake' });
  });

  test('no receipt before the opening balance, also if only one of its items has one', () => {
    expect(attempt(['goods_receipt', '1', '250', 'cream', 9], ['goods_receipt', '1', '360', 'chicken', 9])).toEqual({
      refusal: 'before_first_stocktake',
    });
  });

  test('a receipt at the very moment of the opening balance comes after it', () => {
    const { balances } = attempt(['goods_receipt', '9.5', '360', 'chicken', 10]);

    expect(balances && shown(balances)).toEqual({ chicken: '14.5 for 5120' });
  });

  test('a receipt without any opening balance, and before other receipts', () => {
    const { balances } = attempt(['goods_receipt', '1', '250', 'cream', 0]);

    expect(balances && shown(balances)).toEqual({ cream: '2 for 500' });
  });

  test('the opening balance of one item says nothing about another one', () => {
    const fresh: Fact = ['stocktake', '30', '12', 'egg', 30];
    const { balances } = recordMovements(movementsOf([['stocktake', '5', '340', 'chicken', 10], fresh]), movementsOf([
      ['goods_receipt', '1', '12', 'egg', 30],
      ['goods_receipt', '1', '340', 'chicken', 20],
    ]).map((movement) => ({ ...movement, recordingOrder: 9 })));

    expect(balances && shown(balances)).toEqual({ chicken: '6 for 2040', egg: '31 for 372' });
  });

  test('only the items of the document change', () => {
    const { balances } = attempt(['stocktake', '30', '12', 'egg', 20]);

    expect(balances && [...balances.keys()]).toEqual(['egg']);
  });
});

/*
 * Random documents. The expected numbers are counted in whole thousandths and kopecks, without the decimal library.
 */

const ITEMS = ['chicken', 'cream', 'egg'] as const;

interface RandomLine {
  readonly item: (typeof ITEMS)[number];
  readonly thousandths: bigint;
  readonly kopecks: bigint;
}
interface RandomDocument {
  readonly kind: RecordedMovement['kind'];
  readonly minute: number;
  readonly lines: readonly RandomLine[];
}

const randomDocument: fc.Arbitrary<RandomDocument> = fc.record({
  kind: fc.constantFrom('goods_receipt', 'goods_receipt', 'stocktake'),
  // Few of them on purpose: many documents happen at the same moment.
  minute: fc.integer({ min: 0, max: 4 }),
  lines: fc.uniqueArray(
    fc.record({
      item: fc.constantFrom(...ITEMS),
      thousandths: fc.bigInt({ min: 1n, max: 999_999_999n }),
      kopecks: fc.bigInt({ min: 0n, max: 999_999_999n }),
    }),
    { minLength: 1, maxLength: 3, selector: ({ item }) => item },
  ),
});

function withPoint(units: bigint, places: number): string {
  const digits = String(units).padStart(places + 1, '0');
  return `${digits.slice(0, -places)}.${digits.slice(-places)}`;
}

function toMovements({ kind, minute, lines }: RandomDocument, recordingOrder: number): RecordedMovement[] {
  return lines.map(({ item, thousandths, kopecks }, index) => ({
    kind,
    stockItemId: item,
    quantity: decimal(withPoint(thousandths, 3)),
    price: decimal(withPoint(kopecks, 2)),
    happenedAt: new Date(MOMENT + minute * MINUTE),
    recordingOrder,
    lineNumber: index + 1,
  }));
}

/** Records the documents one after another, as the server does: only the items of the document are written again. */
function recordOneByOne(documents: readonly RandomDocument[]) {
  const movements: RecordedMovement[] = [];
  const accepted: RandomDocument[] = [];
  const balances = new Map<string, StockBalance>();
  for (const [index, document] of documents.entries()) {
    const next = toMovements(document, index + 1);
    const result = recordMovements(movements, next);
    if (result.refusal !== undefined) continue;
    movements.push(...next);
    accepted.push(document);
    for (const [item, balance] of result.balances) balances.set(item, balance);
  }
  return { movements, accepted, balances };
}

test('recording one by one gives the same as calculating everything anew, and both agree with whole numbers', async () => {
  await fc.assert(
    fc.property(fc.array(randomDocument, { maxLength: 15 }), fc.array(fc.nat(), { minLength: 45, maxLength: 45 }), (documents, keys) => {
      const { movements, accepted, balances } = recordOneByOne(documents);
      // The database returns the rows in any order.
      const shuffled = movements.map((movement, index) => ({ movement, key: keys[index] ?? 0 }));
      const anew = calculateStock(shuffled.toSorted((one, other) => one.key - other.key).map(({ movement }) => movement));

      expect(shown(anew)).toEqual(shown(balances));

      const expected = new Map<string, { quantity: bigint; cost: bigint }>();
      for (const { item, thousandths, kopecks } of accepted.flatMap(({ lines }) => lines)) {
        const { quantity, cost } = expected.get(item) ?? { quantity: 0n, cost: 0n };
        expected.set(item, { quantity: quantity + thousandths, cost: cost + thousandths * kopecks });
      }
      expect([...anew.keys()].toSorted()).toEqual([...expected.keys()].toSorted());
      for (const [item, { quantity, cost }] of expected) {
        expect(anew.get(item)?.quantity.times('1000').toString()).toBe(String(quantity));
        expect(anew.get(item)?.cost.times('100000').toString()).toBe(String(cost));
        // Cost divided by quantity in kopecks, exactly half goes up.
        const average = anew.get(item);
        expect(average && averagePriceOf(average)?.toFixed(2)).toBe(withPoint((2n * cost + quantity) / (2n * quantity), 2));
      }
    }),
  );
});

test('receipts make the same stock in whatever order they are recorded', async () => {
  const receipts = fc.array(
    randomDocument.map((document) => ({ ...document, kind: 'goods_receipt' as const })),
    { minLength: 1, maxLength: 10 },
  );
  await fc.assert(
    fc.property(
      receipts.chain((documents) => fc.tuple(fc.constant(documents), fc.shuffledSubarray(documents, { minLength: documents.length }))),
      ([documents, shuffled]) => {
        const opening: RandomDocument = {
          kind: 'stocktake',
          minute: 0,
          lines: ITEMS.map((item) => ({ item, thousandths: 5_000n, kopecks: 34_000n })),
        };

        expect(shown(recordOneByOne([opening, ...shuffled]).balances)).toEqual(
          shown(recordOneByOne([opening, ...documents]).balances),
        );
      },
    ),
  );
});
