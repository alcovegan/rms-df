import { expect, test } from 'vitest';

import { toJsonNumber } from './amount.ts';
import { createDefaultShifts, createFirstShifts } from './default-shifts.ts';
import { idOf, totalOf } from './shifts.ts';

const NOW = new Date('2027-01-01T12:00:00Z');
const NETWORK = createFirstShifts('network', NOW);

test('without the variable there is the usual shift, and with "none" there is nothing', () => {
  for (const wanted of [undefined, '']) expect(createFirstShifts(wanted, NOW)).toEqual(createDefaultShifts(NOW));
  expect(createDefaultShifts(NOW)).toMatchObject([{ number: 241 }]);
  expect(createFirstShifts('none', NOW)).toEqual([]);
});

test('a network has six closed shifts of yesterday, and the first one is the usual one', () => {
  expect(NETWORK).toHaveLength(6);
  expect(NETWORK[0]).toEqual(createDefaultShifts(NOW)[0]);
  for (const { accountingDay, openedAt, closedAt } of NETWORK) {
    expect([accountingDay, openedAt.slice(0, 10), closedAt?.slice(0, 10)]).toEqual(['2026-12-31', '2026-12-31', '2026-12-31']);
    expect(openedAt < (closedAt ?? '')).toBe(true);
  }
});

test('each of them stands somewhere else, has another number and has sold something else', () => {
  const facts = NETWORK.map((shift) => ({ place: shift.pointOfSale, number: shift.number, id: idOf(shift), total: toJsonNumber(totalOf(shift)) }));
  for (const name of ['place', 'number', 'id', 'total'] as const) expect(new Set(facts.map((fact) => fact[name])).size).toBe(6);
});

test('every one of them has sold a dish with a recipe', () => {
  for (const { receipts } of NETWORK) expect(receipts.some(({ lines }) => lines.some(({ dishCode }) => dishCode === '00012'))).toBe(true);
});
