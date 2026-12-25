import { expect, test } from 'vitest';

import { findMissingPart, type StoredGroup } from './group-content.ts';
import { groupM } from './group-m.ts';

const isOfTicket05 = ({ kind = 'goods' }: { readonly kind?: string | undefined }) => kind === 'goods';
/** Group M of ticket 05 as the database returns it: there was nothing to cook. */
const OLD: StoredGroup = {
  ...groupM,
  brands: groupM.brands.map((brand) => ({ umbrellaBrandId: null, ...brand })),
  venueBrands: groupM.venueBrands.map((link) => ({ ...link, endsOn: null })),
  stockItems: groupM.stockItems.filter(isOfTicket05).map((item) => ({ ...item, kind: 'goods' as const })),
  recipes: [],
};

test('group M of ticket 05 gets its preparations and recipes', () => {
  const missing = findMissingPart(OLD, groupM);

  expect(missing?.users).toEqual([]);
  expect(missing?.stockItems.map(({ name }) => name)).toEqual(['Соус «Цезарь»', 'Чесночное масло', 'Заправка для салата']);
  expect(missing?.recipes).toEqual(groupM.recipes);
});

test('goods and recipes that somebody has added do not matter', () => {
  const stored = {
    ...OLD,
    stockItems: [...groupM.stockItems, { id: 'own', name: 'Своё', unit: 'kg' as const }],
    recipes: [...(groupM.recipes ?? []), { id: 'own' }],
  };

  expect(findMissingPart(stored, groupM)).toBeUndefined();
});

test('everything in a recipe is an item of the group', () => {
  const ids = new Set(groupM.stockItems.map(({ id }) => id));

  for (const { preparationId, ingredients } of groupM.recipes ?? []) {
    expect([preparationId, ...ingredients.map(({ stockItemId }) => stockItemId)].filter((id) => !ids.has(id))).toEqual([]);
  }
});
