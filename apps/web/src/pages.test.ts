import { GROUP_SECTIONS, levelAt, type Role, ROLES } from '@rms/domain';
import { describe, expect, test } from 'vitest';

import { firstPageOf, mainPagesOf, openingOf, openingOfAddress, pageAt, PAGE_NAMES, type PageFacts, type PageName } from './pages.ts';
import type { Person } from './session/person.ts';

const ID = '0190aaaa-0000-7000-8000-000000000001';
const VENUE = { id: ID, name: 'Самовар' };

type Someone = Pick<Person, 'isOwner' | 'access'>;
const OTHER = '0190aaaa-0000-7000-8000-000000000002';

/** As the server tells it. `venueIds`: undefined for the whole group. */
function withRoles(...given: readonly { readonly role: Role; readonly venueIds?: readonly string[] }[]): Someone {
  const levelsAt = (place: string | null) => Object.fromEntries(GROUP_SECTIONS.map((section) => [section, levelAt(given.map(({ role, venueIds }) => ({ role, scope: venueIds ? new Set(venueIds) : 'group' })), section, place)]));
  const ids = [...new Set(given.flatMap(({ venueIds = [] }) => venueIds))];
  const roles = given.map(({ role, venueIds }) => ({ role, wholeGroup: !venueIds, cities: [], venues: (venueIds ?? []).map((id) => ({ ...VENUE, id })) }));
  return { isOwner: given.some(({ role }) => role === 'owner'), access: { roles, everywhere: levelsAt(null), venues: ids.map((id) => ({ id, levels: levelsAt(id) })) } };
}

function withRole(role: Role, wholeGroup = true): Someone {
  return withRoles({ role, ...(!wholeGroup && { venueIds: [ID] }) });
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

describe('several roles', () => {
  const nina = withRoles({ role: 'manager', venueIds: [ID] }, { role: 'buyer', venueIds: [ID, OTHER] });

  test('a page is open if one of them opens it somewhere, and only there if it is about one venue', () => {
    expect([openingOf(nina, 'count'), openingOf(nina, 'count', ID), openingOf(nina, 'count', OTHER), openingOf(nina, 'receipt', OTHER)]).toEqual(['open', 'open', 'closed', 'open']);
  });

  test('a page that needs two sections needs them at the same place', () => {
    const apart = withRoles({ role: 'chef', venueIds: [ID] }, { role: 'buyer', venueIds: [OTHER] });
    expect([openingOf(apart, 'morning'), openingOf(apart, 'receipt'), openingOf(apart, 'price_rises')]).toEqual(['open', 'open', 'closed']);
    expect(openingOf(nina, 'price_rises')).toBe('open');
  });

  test('common things take one role that decides and works everywhere', () => {
    expect(openingOf(withRoles({ role: 'chef', venueIds: [ID] }, { role: 'brand_manager' }), 'new_recipe')).toBe('common');
    expect(openingOf(withRoles({ role: 'chef' }, { role: 'manager', venueIds: [ID] }), 'new_recipe')).toBe('open');
  });

  test('an address that names a venue is decided by that one, whatever else is said', () => {
    expect([openingOfAddress(nina, `/venues/${ID}/2026-12-31`), openingOfAddress(nina, `/venues/${OTHER}/2026-12-31`, ID)]).toEqual(['open', 'closed']);
    expect([openingOfAddress(nina, `/stock?warehouse=${ID}`, OTHER), openingOfAddress(nina, `/stock/receipt?order=${ID}`, OTHER)]).toEqual(['closed', 'open']);
  });
});

describe('the navigation has only what is open', () => {
  const namesFor = (person: Someone) => mainPagesOf(person).map(({ name }) => name);

  test.each([
    ['owner', ['morning', 'stock', 'recipes', 'journal', 'shifts', 'system']],
    ['brand_manager', ['morning', 'recipes', 'shifts']],
    ['chef', ['morning', 'stock', 'recipes', 'journal', 'shifts']],
    ['purchasing_manager', ['morning', 'stock', 'recipes', 'journal']],
    // Whoever has no «Склад» finds the purchases in its place.
    ['buyer', ['purchases']],
    ['manager', ['morning', 'stock', 'recipes', 'journal', 'shifts']],
    ['assistant_manager', ['stock', 'recipes', 'journal', 'shifts']],
    ['accountant', ['morning', 'stock', 'journal', 'shifts']],
  ] as const)('%s', (role, names) => {
    expect(namesFor(withRole(role))).toEqual(names);
    expect(namesFor(withRole(role, false))).toEqual(names);
  });

  test('of two roles everything that one of them opens', () => {
    expect(namesFor(withRoles({ role: 'brand_manager', venueIds: [ID] }, { role: 'buyer', venueIds: [OTHER] }))).toEqual(['morning', 'purchases', 'recipes', 'shifts']);
    expect(namesFor({ isOwner: false, access: null })).toEqual([]);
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
