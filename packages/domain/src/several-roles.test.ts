import * as fc from 'fast-check';
import { describe, expect, test } from 'vitest';

import { ACCESS_LEVELS, GIVEN_ROLES, type Grant, GROUP_SECTIONS, isInside, isNowhere, levelAt, levelOf, mayDo, overlapOf, type Scope, scopeWhere, unionOf } from './index.ts';

const at = (role: Grant['role'], ...venues: string[]): Grant => ({ role, scope: new Set(venues) });
const everywhere = (role: Grant['role']): Grant => ({ role, scope: 'group' });

describe('the examples of the product description', () => {
  test('S44: a manager of venue 1 and a buyer of the city records a purchase in venue 2 and sees neither its stock nor its sales', () => {
    const anna = [at('manager', 'station'), at('buyer', 'station', 'forest', 'market')];
    expect(scopeWhere(anna, 'goods_receipts', 'decides')).toEqual(new Set(['station', 'forest', 'market']));
    for (const section of ['stock', 'sales_and_shifts', 'cost'] as const) expect(scopeWhere(anna, section, 'sees')).toEqual(new Set(['station']));
    expect([levelAt(anna, 'stock', 'forest'), levelAt(anna, 'sales_and_shifts', 'forest'), levelAt(anna, 'goods_receipts', 'forest')]).toEqual(['none', 'none', 'decides']);
  });

  test('S53: in one venue each section has the role that allows more', () => {
    const boris = [at('assistant_manager', 'station'), at('brand_manager', 'station')];
    expect([levelAt(boris, 'stock', 'station'), levelAt(boris, 'sale_prices', 'station')]).toEqual(['proposes', 'decides']);
  });
});

test('the same level in several roles adds up their places, and once the whole group is enough', () => {
  const both = [at('manager', 'station'), at('assistant_manager', 'forest')];
  expect(scopeWhere(both, 'stock', 'sees')).toEqual(new Set(['station', 'forest']));
  expect(scopeWhere(both, 'stock', 'decides')).toEqual(new Set(['station']));
  expect(scopeWhere([...both, everywhere('accountant')], 'stock', 'sees')).toBe('group');
  expect(scopeWhere([...both, everywhere('accountant')], 'stock', 'decides')).toEqual(new Set(['station']));
});

test('nobody with a role that reaches it, or with a role that works nowhere yet: no place', () => {
  expect(scopeWhere([], 'stock', 'sees')).toEqual(new Set());
  expect(scopeWhere([everywhere('buyer')], 'stock', 'sees')).toEqual(new Set());
  expect(scopeWhere([at('manager')], 'stock', 'sees')).toEqual(new Set());
  expect([levelAt([], 'stock', 'station'), levelAt([], 'stock', null)]).toEqual(['none', 'none']);
});

test('what belongs to no venue is decided by the roles for the whole group alone', () => {
  const chef = [at('chef', 'station'), everywhere('brand_manager')];
  expect(levelAt(chef, 'recipes', null)).toBe('sees');
  expect(levelAt(chef, 'recipes', 'station')).toBe('decides');
  expect(levelAt([everywhere('chef'), at('manager', 'station')], 'recipes', null)).toBe('decides');
});

const VENUES = ['a', 'b', 'c'];
const anyScope = fc.oneof(fc.constant<Scope>('group'), fc.subarray(VENUES).map((ids): Scope => new Set(ids)));
const anyGrants = fc.array(fc.record({ role: fc.constantFrom('owner' as const, ...GIVEN_ROLES), scope: anyScope }), { maxLength: 4 });
const anyPlace = fc.constantFrom(...VENUES, 'foreign', null);

describe('whatever roles somebody has', () => {
  test('a place is in the scope of a level exactly if one single role reaches that level right there', () => {
    void fc.assert(
      fc.property(anyGrants, fc.constantFrom(...GROUP_SECTIONS), anyPlace, (grants, section, place) => {
        for (const level of ACCESS_LEVELS.slice(1)) {
          const byOne = grants.some((grant) => mayDo(grant, { section, level, place } as Parameters<typeof mayDo>[1]));
          expect(isInside(scopeWhere(grants, section, level), place)).toBe(byOne);
        }
      }),
    );
  });

  test('the level at a place is the highest of the roles that work there', () => {
    void fc.assert(
      fc.property(anyGrants, fc.constantFrom(...GROUP_SECTIONS), anyPlace, (grants, section, place) => {
        const there = grants.filter(({ scope }) => scope === 'group' || (place !== null && scope.has(place))).map(({ role }) => ACCESS_LEVELS.indexOf(levelOf(role, section)));
        expect(ACCESS_LEVELS.indexOf(levelAt(grants, section, place))).toBe(Math.max(0, ...there));
      }),
    );
  });

  test('a union has what is in one of its scopes, an overlap what is in both', () => {
    void fc.assert(
      fc.property(anyScope, anyScope, anyPlace, (one, other, place) => {
        expect(isInside(unionOf([one, other]), place)).toBe(isInside(one, place) || isInside(other, place));
        expect(isInside(overlapOf(one, other), place)).toBe(isInside(one, place) && isInside(other, place));
      }),
    );
  });
});

test('only without any venue a scope is nowhere, and nothing is added up to nowhere', () => {
  expect([isNowhere('group'), isNowhere(new Set(['a'])), isNowhere(new Set())]).toEqual([false, false, true]);
  expect(isNowhere(unionOf([]))).toBe(true);
});
