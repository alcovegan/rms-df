import { decimal, type WarehouseState } from '@rms/domain';
import { describe, expect, test } from 'vitest';

import { readState, toStateRow } from './warehouse-states.ts';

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

test('a kept state comes back with every digit and with the items of which nothing is left', () => {
  const state = readState(keep(STATE), EARLIER_VERSIONS);

  expect(state?.before).toEqual(STATE.before);
  expect(state?.earlierVersions).toBe(EARLIER_VERSIONS);
  expect([...(state?.balances ?? [])].map(([item, { quantity, cost }]) => `${item}: ${quantity.toString()} for ${cost.toString()}`)).toEqual([
    'chicken: 14.5 for 5120.0000000001',
    'cream: 0 for 0',
  ]);
});

describe('a state is of no use', () => {
  test('if there are other documents before it now', () => {
    expect(readState(keep(STATE), EARLIER_VERSIONS + 1)).toBeUndefined();
    expect(readState(keep(STATE), EARLIER_VERSIONS - 1)).toBeUndefined();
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
    expect(readState({ ...row, ...change }, EARLIER_VERSIONS)).toBeUndefined();
  });

  test('if somebody has written another number of documents into it, even the right one', () => {
    expect(readState({ ...row, earlierVersions: EARLIER_VERSIONS + 1 }, EARLIER_VERSIONS + 1)).toBeUndefined();
  });
});
