import { describe, expect, test } from 'vitest';

import { type AccessLevel, GIVEN_ROLES, type Grant, GROUP_SECTIONS, levelOf, mayDo, reaches, type Role, ROLES } from './index.ts';

const IN_ORDER: readonly AccessLevel[] = ['none', 'sees', 'proposes', 'decides_within', 'decides'];

test('there are eight roles, and all but the owner can be given', () => {
  expect(Object.values(ROLES)).toHaveLength(8);
  expect(Object.keys(ROLES).filter((role) => !GIVEN_ROLES.some((given) => given === role))).toEqual(['owner']);
});

test('the twelve sections of the product are without the technical one', () => {
  expect(GROUP_SECTIONS).toHaveLength(12);
  expect(GROUP_SECTIONS).not.toContain('system');
});

test('a level is enough for itself and for every level before it', () => {
  for (const [place, level] of IN_ORDER.entries()) {
    expect(IN_ORDER.map((needed) => reaches(level, needed))).toEqual(IN_ORDER.map((_needed, other) => other <= place));
  }
});

test('only sale prices and purchase orders have a limit', () => {
  const limited = (Object.keys(ROLES) as Role[]).flatMap((role) => GROUP_SECTIONS.filter((section) => levelOf(role, section) === 'decides_within'));
  expect(new Set(limited)).toEqual(new Set(['sale_prices', 'purchase_orders']));
});

describe('where', () => {
  const dariaAtRiver: Grant = { role: 'manager', scope: new Set(['river']) };
  const receives = { section: 'goods_receipts', level: 'decides' } as const;

  test('a role works in its venues and nowhere else', () => {
    expect(mayDo(dariaAtRiver, { ...receives, place: 'river' })).toBe(true);
    expect(mayDo(dariaAtRiver, { ...receives, place: 'station' })).toBe(false);
    expect(mayDo({ role: 'manager', scope: new Set() }, { ...receives, place: 'river' })).toBe(false);
  });

  test('what belongs to no venue is only inside of the whole group', () => {
    expect(mayDo(dariaAtRiver, { ...receives, place: null })).toBe(false);
    expect(mayDo({ role: 'manager', scope: 'group' }, { ...receives, place: null })).toBe(true);
  });

  test('being everywhere does not raise the level', () => {
    expect(mayDo({ role: 'accountant', scope: 'group' }, { ...receives, place: 'river' })).toBe(false);
    expect(mayDo({ role: 'accountant', scope: 'group' }, { section: 'goods_receipts', level: 'sees', place: 'river' })).toBe(true);
  });
});
