import { createHash } from 'node:crypto';

import { CALCULATION_VERSION, calculateWarehouse, decimal, type WarehouseEntry, type WarehouseState } from '@rms/domain';
import { describe, expect, test, vi } from 'vitest';

import { toStoredBalances } from './balances.ts';
import { readState, toStateRow, type UselessState } from './warehouse-states.ts';

const WAREHOUSE = '019b7000-0000-7000-8000-000000000401';
const STATE: WarehouseState = {
  before: new Date('2026-12-25T09:00:00.001Z'),
  balances: new Map([
    ['chicken', { quantity: decimal('14.5'), cost: decimal('5120.0000000001') }],
    ['cream', { quantity: decimal('0'), cost: decimal('0') }],
  ]),
};
const EARLIER_VERSIONS = 512;

/** What the database gives back: JSON as it was written. */
function keep(state: WarehouseState) {
  const row = toStateRow(WAREHOUSE, state, EARLIER_VERSIONS);
  return { ...row, balances: JSON.parse(JSON.stringify(row.balances)) as typeof row.balances };
}

const onUselessState = vi.fn<(state: UselessState) => void>();

test('a kept state comes back with every digit and with the items of which nothing is left', () => {
  onUselessState.mockReset();
  const state = readState(keep(STATE), EARLIER_VERSIONS, onUselessState);

  expect(onUselessState).not.toHaveBeenCalled();
  expect(state?.before).toEqual(STATE.before);
  expect(state?.earlierVersions).toBe(EARLIER_VERSIONS);
  expect([...(state?.balances ?? [])].map(([item, { quantity, cost }]) => `${item}: ${quantity.toString()} for ${cost.toString()}`)).toEqual([
    'chicken: 14.5 for 5120.0000000001',
    'cream: 0 for 0',
  ]);
});

describe('a state is of no use', () => {
  test('if there are other documents before it now', () => {
    expect(readState(keep(STATE), EARLIER_VERSIONS + 1, onUselessState)).toBeUndefined();
    expect(readState(keep(STATE), EARLIER_VERSIONS - 1, onUselessState)).toBeUndefined();
  });

  const row = keep(STATE);
  const [chicken, cream] = row.balances;
  if (!chicken || !cream) throw new Error('The state has two items');
  test.each([
    ['another quantity', { balances: [{ ...chicken, quantity: '14.501' }, cream] }],
    ['another cost', { balances: [{ ...chicken, cost: '5120.0000000002' }, cream] }],
    ['an item less', { balances: [chicken] }],
    ['nothing in it', { balances: [] }],
    ['another moment', { before: new Date('2026-12-25T09:00:00.002Z') }],
    ['another warehouse', { warehouseId: '019b7000-0000-7000-8000-000000000402' }],
    ['no checksum', { checksum: '' }],
  ])('if somebody has written into it: %s', (_what, change) => {
    expect(readState({ ...row, ...change }, EARLIER_VERSIONS, onUselessState)).toBeUndefined();
  });

  test('if somebody has written another number of documents into it, even the right one', () => {
    expect(readState({ ...row, earlierVersions: EARLIER_VERSIONS + 1 }, EARLIER_VERSIONS + 1, onUselessState)).toBeUndefined();
  });

  test('and somebody hears of it: which one it is, and nothing of what is in it', () => {
    onUselessState.mockReset();
    readState(row, EARLIER_VERSIONS + 1, onUselessState);

    expect(onUselessState.mock.calls).toEqual([[{ warehouseId: WAREHOUSE, before: STATE.before }]]);
  });
});

/*
 * A kept state is used as long as its version is the one of the calculation. So whoever changes what comes out of the same
 * documents, or what a state contains, has to raise the version, or the mistakes that were repaired live on in the states.
 */

/** What the calculation of this version makes of the documents below. After raising the version write down the new one. */
const KNOWN = { version: 2, checksum: '88dc2007a202d38aa075c8d00e4d2ea27ddc5470edda2139a34ad3ce8898a042' };

/** Everything that decides about digits: averages without an end, halves, the last of something, three levels of cooking. */
function smallWarehouse(): WarehouseEntry[] {
  const at = (minute: number, recordingOrder: number, lineNumber = 1) => ({ happenedAt: new Date(Date.UTC(2026, 0, 1, 9, minute)), recordingOrder, lineNumber });
  const bring = (kind: 'goods_receipt' | 'stocktake', stockItemId: string, quantity: string, price: string, place: ReturnType<typeof at>) =>
    ({ kind, stockItemId, quantity: decimal(quantity), price: decimal(price), ...place });
  const cook = (stockItemId: string, quantity: string, taken: Readonly<Record<string, string>>, place: ReturnType<typeof at>) => {
    const ingredients = Object.entries(taken).map(([item, amount]) => ({ stockItemId: item, quantity: decimal(amount) }));
    return { kind: 'cooking' as const, stockItemId, quantity: decimal(quantity), ingredients, ...place };
  };
  return [
    bring('stocktake', 'oil', '3', '33.35', at(0, 1)),
    bring('stocktake', 'salt', '0', '20', at(0, 1, 2)),
    bring('goods_receipt', 'garlic', '0.7', '410.99', at(1, 2)),
    // Half of the last digit: 0.0000000001 / 2.
    bring('goods_receipt', 'basil', '0.00000001', '0.01', at(1, 2, 2)),
    cook('garlic oil', '1.1', { oil: '1', garlic: '0.3', salt: '0', basil: '0.000000005' }, at(2, 3)),
    bring('goods_receipt', 'oil', '2.337', '41.07', at(3, 5)),
    cook('dressing', '0.9', { 'garlic oil': '0.3333333333', oil: '0.013' }, at(3, 4)),
    cook('sauce', '7', { dressing: '0.9', 'garlic oil': '0.1', garlic: '0.4' }, at(4, 6)),
    bring('goods_receipt', 'garlic oil', '1', '0', at(5, 7)),
    cook('garlic oil', '1', { oil: '4.324' }, at(6, 8)),
  ];
}

test('the calculation makes the same of the same documents as when its states were kept', () => {
  const { balances, states } = calculateWarehouse(smallWarehouse(), { distance: 3 });
  const kept = states.map((state) => [state.before, toStateRow(WAREHOUSE, state, 0).balances]);
  const checksum = createHash('sha256').update(JSON.stringify([kept, toStoredBalances(balances)])).digest('hex');

  // Another version has other results, and this test has nothing to say about them.
  const expected = CALCULATION_VERSION === KNOWN.version ? KNOWN.checksum : checksum;
  expect(checksum, 'The calculation or a state has changed: raise CALCULATION_VERSION, then write the new version and checksum here').toBe(expected);
});
