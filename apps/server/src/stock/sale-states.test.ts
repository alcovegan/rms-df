import { createHash } from 'node:crypto';

import { averagePriceOf, CALCULATION_VERSION, calculateWarehouse, decimal, type LedgerEntry, type RecordedSale, type WarehouseState } from '@rms/domain';
import { expect, test, vi } from 'vitest';

import { balanceOf, toStoredBalances } from './balances.ts';
import { readState, toStateRow } from './warehouse-states.ts';

const WAREHOUSE = '019b7000-0000-7000-8000-000000000401';
const at = (minute: number) => new Date(Date.UTC(2026, 0, 1, 9, minute));
const bring = (stockItemId: string, quantity: string, price: string, minute: number): LedgerEntry => ({
  kind: 'goods_receipt',
  stockItemId,
  quantity: decimal(quantity),
  price: decimal(price),
  happenedAt: at(minute),
  recordingOrder: minute,
  lineNumber: 1,
});
const sell = (minute: number, taken: Readonly<Record<string, string>>): RecordedSale => ({
  kind: 'sale',
  happenedAt: at(minute),
  tillShiftId: 'one',
  dishCode: '12',
  ingredients: Object.entries(taken).map(([stockItemId, quantity]) => ({ stockItemId, quantity: decimal(quantity) })),
});

/** Below zero, closed in part, closed exactly, counted as nothing, not counted at all. */
const ENTRIES: readonly LedgerEntry[] = [
  bring('oil', '3', '33.35', 0),
  bring('salt', '0', '20', 0),
  sell(1, { oil: '1.7', salt: '0.3', basil: '1' }),
  sell(2, { oil: '1.4' }),
  bring('oil', '0.05', '41.07', 3),
  sell(4, { oil: '0.0000000001', salt: '1' }),
  bring('oil', '1', '50', 5),
  bring('salt', '1.3', '25', 5),
  sell(6, { oil: '2', salt: '0.1' }),
];

/** Like the one in `warehouse-states.test.ts`: what this version of the calculation makes of sales. */
const KNOWN = { version: 2, checksum: '3cb683f51965686943334d05073f35a518e73a7342d950e394c2529a9cfabc6b' };

test('the calculation makes the same of the same sales as when its states were kept', () => {
  const { balances, states, sales, difference } = calculateWarehouse(ENTRIES, { distance: 2 });
  const kept = states.map((state) => [state.before, toStateRow(WAREHOUSE, state, 0).balances]);
  const checksum = createHash('sha256').update(JSON.stringify([kept, toStoredBalances(balances), [...sales.values()], difference])).digest('hex');

  const expected = CALCULATION_VERSION === KNOWN.version ? KNOWN.checksum : checksum;
  expect(checksum, 'The calculation or a state has changed: raise CALCULATION_VERSION, then write the new version and checksum here').toBe(expected);
});

test('a kept state remembers the last price, and going on from it ends where the whole way ends', () => {
  const whole = calculateWarehouse(ENTRIES, { distance: 1 });
  for (const state of whole.states) {
    const row = toStateRow(WAREHOUSE, state, 7, '3 42');
    const start = readState({ ...row, balances: JSON.parse(JSON.stringify(row.balances)) as typeof row.balances }, 7, vi.fn<() => void>(), '3 42');
    if (!start) throw new Error('The state is right');
    const rest = calculateWarehouse(ENTRIES.filter(({ happenedAt }) => happenedAt >= start.before), { start });
    expect(toStoredBalances(rest.balances)).toEqual(toStoredBalances(whole.balances));
  }
});

test('a state is of no use if other sales are older than it now, also if there are as many', () => {
  const state: WarehouseState = { before: at(9), balances: new Map() };
  const row = toStateRow(WAREHOUSE, state, 7, '3 42');
  const onUselessState = vi.fn<() => void>();

  for (const now of ['4 42', '3 43', '0 0']) expect(readState(row, 7, onUselessState, now)).toBeUndefined();
  expect(readState({ ...row, earlierSales: '3 43' }, 7, onUselessState, '3 43'), 'somebody has written into it').toBeUndefined();
  expect(onUselessState).toHaveBeenCalledTimes(4);
});

test('a balance below zero shows the last average price', () => {
  const [stored] = toStoredBalances(calculateWarehouse([bring('oil', '3', '10', 0), sell(1, { oil: '4' })]).balances);
  if (!stored) throw new Error('There is oil');

  expect(stored).toMatchObject({ quantity: '-1', cost: '-10', lastQuantity: '3', lastCost: '30' });
  expect(averagePriceOf(balanceOf(stored))?.toString()).toBe('10');
});
