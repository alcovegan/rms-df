import { describe, expect, test } from 'vitest';

import { findAccessProblem, SECTIONS } from './index.ts';

test('there are the 12 sections of the product description and the system itself', () => {
  expect(Object.keys(SECTIONS)).toHaveLength(13);
  expect(SECTIONS.sale_prices).toBe('Цены продажи');
});

describe('declaration of access', () => {
  test.each(['sees', 'proposes', 'decides'])('every section has the level "%s"', (level) => {
    for (const section of Object.keys(SECTIONS)) expect(findAccessProblem({ section, level, place: 'none' })).toBeUndefined();
  });

  test('"decides within" is only for sale prices and purchase orders', () => {
    const allowed = Object.keys(SECTIONS).filter(
      (section) => findAccessProblem({ section, level: 'decides_within', place: 'none' }) === undefined,
    );

    expect(allowed.toSorted()).toEqual(['purchase_orders', 'sale_prices']);
  });

  test.each([
    ['nothing', undefined, /no access/],
    ['null', null, /no access/],
    ['a word', 'public', /no access/],
    ['no section', { level: 'sees', place: 'none' }, /section/],
    ['an unknown section', { section: 'warehouse', level: 'sees', place: 'none' }, /section/],
    ['a section named like a property of every object', { section: 'constructor', level: 'sees', place: 'none' }, /section/],
    ['a section that is not a text', { section: 5, level: 'sees', place: 'none' }, /section/],
    ['no level', { section: 'menu', place: 'none' }, /level/],
    ['an unknown level', { section: 'menu', level: 'none', place: 'none' }, /unknown level "none"/],
    ['a limit where there are none', { section: 'menu', level: 'decides_within', place: 'none' }, /has no level "decides_within"/],
  ])('%s is refused with a reason', (_what, declaration, reason) => {
    expect(findAccessProblem(declaration)).toMatch(reason);
  });
});

test.each([[{ section: 'menu', place: 'none' }], [{ section: 'menu', level: 5, place: 'none' }]])('a level that is missing or no text is called so, not an unknown one: %j', (declaration) => {
  expect(findAccessProblem(declaration)).toBe('no level is declared');
});
