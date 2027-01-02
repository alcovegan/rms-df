import { describe, expect, test } from 'vitest';

import { levelOf, mayDo, reaches, ROLES } from './index.ts';

/**
 * Section 5 of the product description, typed by hand (S47). `D` decides, `W` decides within a limit, `P` proposes,
 * `S` sees, `-` nothing. The columns are the eight roles in the order of the table there.
 */
const COLUMNS = ['owner', 'brand_manager', 'chef', 'purchasing_manager', 'buyer', 'manager', 'assistant_manager', 'accountant'] as const;
const TABLE = {
  menu: 'D D P S - P P -',
  sale_prices: 'D D S - - W S S',
  recipes: 'D S D S - P S -',
  suppliers: 'D - S D S S S S',
  purchase_orders: 'D - - D - W P S',
  goods_receipts: 'D - - S D D D S',
  stock: 'D - S S - D P S',
  sales_and_shifts: 'D S S - - D S S',
  cost: 'S S S S - S - S',
  employees_and_roles: 'D - - - - D S -',
  period_closing: 'D - - - - - - D',
  group_structure: 'D - - - - - - -',
} as const;
const LETTERS = { '-': 'none', S: 'sees', P: 'proposes', W: 'decides_within', D: 'decides' } as const;
/** Each includes those before it. */
const ORDER = ['none', 'sees', 'proposes', 'decides_within', 'decides'] as const;
const WITH_LIMIT: readonly string[] = ['sale_prices', 'purchase_orders'];

type Section = keyof typeof TABLE;
const SECTIONS = Object.keys(TABLE) as Section[];

function expected(section: Section, column: number): (typeof ORDER)[number] {
  const letter = TABLE[section].split(' ')[column] as keyof typeof LETTERS;
  return LETTERS[letter];
}

const OWN = 'venue of the role';
const OTHER = 'venue of somebody else';

test('there are the eight roles of the table with their titles', () => {
  expect(ROLES).toEqual({
    owner: 'Владелец',
    brand_manager: 'Бренд-менеджер',
    chef: 'Шеф-повар',
    purchasing_manager: 'Менеджер по закупкам',
    buyer: 'Закупщик',
    manager: 'Управляющий',
    assistant_manager: 'Помощник управляющего',
    accountant: 'Бухгалтер',
  });
});

test('every role has in each of the 12 sections the level of the table', () => {
  const told = COLUMNS.map((role) => [role, Object.fromEntries(SECTIONS.map((section) => [section, levelOf(role, section)]))]);
  const wanted = COLUMNS.map((role, column) => [role, Object.fromEntries(SECTIONS.map((section) => [section, expected(section, column)]))]);
  expect(Object.fromEntries(told)).toEqual(Object.fromEntries(wanted));
});

/** Something is never asked for `none`: every address wants at least to see. */
const NEEDED = ORDER.filter((level) => level !== 'none');

test('each level includes all those before it', () => {
  const told = ORDER.map((level) => [level, NEEDED.filter((needed) => reaches(level, needed))]);
  const wanted = ORDER.map((level, has) => [level, NEEDED.filter((needed) => has >= ORDER.indexOf(needed))]);
  expect(told).toEqual(wanted);
});

/** 10 sections of 4 levels and 2 of 5, each inside and outside of the area: 100 checks, here for every role that there is. */
describe.each(SECTIONS)('%s', (section) => {
  const needed = NEEDED.filter((level) => level !== 'decides_within' || WITH_LIMIT.includes(section));

  test.each(COLUMNS.map((role, column) => [role, column] as const))('%s: inside what the table says, outside nothing', (role, column) => {
    const has = ORDER.indexOf(expected(section, column));
    for (const level of needed) {
      const allowed = has >= ORDER.indexOf(level);
      const own = { role, scope: new Set([OWN]) };
      expect(mayDo(own, { section, level, place: OWN }), `${level}, own venue`).toBe(allowed);
      expect(mayDo(own, { section, level, place: OTHER }), `${level}, other venue`).toBe(false);
      expect(mayDo(own, { section, level, place: null }), `${level}, what belongs to no venue`).toBe(false);
      for (const place of [OWN, OTHER, null]) {
        expect(mayDo({ role, scope: 'group' }, { section, level, place }), `${level}, whole group, ${place}`).toBe(allowed);
      }
      expect(mayDo({ role, scope: new Set<string>() }, { section, level, place: OWN }), `${level}, no venue at all`).toBe(false);
    }
  });
});
