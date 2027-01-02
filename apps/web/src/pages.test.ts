import { type Role, ROLES } from '@rms/domain';
import { describe, expect, test } from 'vitest';

import { firstPageOf, openingOf, pageAt, PAGE_NAMES, type PageFacts, type PageName } from './pages.ts';
import type { Person } from './session/person.ts';

const ID = '0190aaaa-0000-7000-8000-000000000001';
const VENUE = { id: ID, name: 'Самовар' };

function withRole(role: Role, wholeGroup = true): Pick<Person, 'isOwner' | 'access'> {
  return { isOwner: role === 'owner', access: { role, scope: { wholeGroup, cities: [], venues: wholeGroup ? [] : [VENUE] } } };
}

const ALWAYS: readonly PageName[] = ['me', 'system'];
const MORNING: readonly PageName[] = ['morning', 'part_morning', 'venue_day'];
const PURCHASES: readonly PageName[] = ['purchases'];
const RECIPES: readonly PageName[] = ['recipes'];
const SHIFTS: readonly PageName[] = ['shifts', 'shift'];
const STOCK: readonly PageName[] = ['stock', 'count_result', 'shortages', 'journal'];
const RISES: readonly PageName[] = ['price_rises', 'part_price_rises'];
const WORK: readonly PageName[] = ['opening', 'cooking', 'count'];

/** From the table of the roles in the description of the product, by hand. */
const OPEN: Readonly<Record<Exclude<Role, 'owner'>, readonly PageName[]>> = {
  brand_manager: [...MORNING, ...RECIPES, ...SHIFTS],
  chef: [...MORNING, ...STOCK, 'part_shortages', ...PURCHASES, ...RECIPES, 'new_recipe', ...SHIFTS],
  purchasing_manager: [...MORNING, ...STOCK, 'part_shortages', ...RISES, ...PURCHASES, 'order', 'agreed_price', ...RECIPES],
  buyer: [...PURCHASES, 'receipt', 'correction'],
  manager: [...MORNING, ...STOCK, 'part_shortages', ...RISES, ...WORK, 'receipt', 'correction', ...PURCHASES, 'order', ...RECIPES, ...SHIFTS, 'employees'],
  assistant_manager: [...STOCK, 'receipt', 'correction', ...PURCHASES, ...RECIPES, ...SHIFTS, 'employees'],
  accountant: [...MORNING, ...STOCK, 'part_shortages', ...RISES, ...PURCHASES, ...SHIFTS],
};

describe('which pages a role opens', () => {
  test.each(Object.entries(OPEN) as [Role, readonly PageName[]][])('%s', (role, pages) => {
    expect(PAGE_NAMES.filter((name) => openingOf(withRole(role), name) === 'open').toSorted()).toEqual([...ALWAYS, ...pages].toSorted());
  });

  test('an owner opens all of them', () => {
    expect(PAGE_NAMES.filter((name) => openingOf(withRole('owner'), name) !== 'open')).toEqual([]);
  });

  test('without a role there is nothing but the own page', () => {
    expect(PAGE_NAMES.filter((name) => openingOf({ isOwner: false, access: null }, name) === 'open')).toEqual(['me']);
  });

  test('what the whole group has in common is not changed by a role for some of the venues', () => {
    expect(openingOf(withRole('chef', false), 'new_recipe')).toBe('common');
    expect(openingOf(withRole('purchasing_manager', false), 'agreed_price')).toBe('common');
    expect(openingOf(withRole('manager', false), 'agreed_price')).toBe('closed');
    expect(openingOf(withRole('manager', false), 'order')).toBe('open');
  });

  test('a page that does not say whom it is for cannot be added', () => {
    // Decided by the compiler: `true` would not fit as soon as `access` may be missing.
    const isEnoughWithout: Omit<PageFacts, 'access'> extends PageFacts ? true : false = false;
    expect(isEnoughWithout).toBe(false);
  });
});

test.each([
  ['brand_manager', '/'],
  ['buyer', '/purchases'],
  ['assistant_manager', '/stock'],
  ['accountant', '/'],
  ['manager', '/'],
] as const)('%s begins at %s', (role, address) => {
  expect(firstPageOf(withRole(role))).toMatchObject({ address });
});

test('every role has a page to begin with', () => {
  expect((Object.keys(ROLES) as Role[]).filter((role) => firstPageOf(withRole(role)).name === 'me')).toEqual([]);
});

test.each([
  ['/', 'morning'],
  [`/cities/${ID}`, 'part_morning'],
  [`/brands/${ID}/shortages`, 'part_shortages'],
  [`/cities/${ID}/price-rises`, 'part_price_rises'],
  [`/venues/${ID}/2026-12-31`, 'venue_day'],
  [`/venues/${ID}/plan`, 'plan'],
  ['/stock/count', 'count'],
  [`/stock/count/${ID}`, 'count_result'],
  [`/stock/correction/${ID}`, 'correction'],
  ['/structure/new/city', 'structure_form'],
  ['/employees', 'employees'],
  ['/employees/new', 'employee'],
  [`/employees/${ID}/link`, 'employee'],
  [`/shifts/${ID}`, 'shift'],
  ['/nowhere', 'system'],
  ['/stock/nowhere', 'system'],
])('%s is the page %s', (address, name) => {
  expect(pageAt(address)).toBe(name);
});
