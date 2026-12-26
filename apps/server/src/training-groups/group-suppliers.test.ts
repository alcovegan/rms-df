import { expect, test } from 'vitest';

import { findMissingPart, type StoredGroup } from './group-content.ts';
import { groupM } from './group-m.ts';

/** Group M of ticket 08 as the database returns it: nobody supplies it. */
const { suppliers: _suppliers, agreedPrices: _prices, ...rest } = groupM;
const OLD: StoredGroup = {
  ...rest,
  brands: groupM.brands.map((brand) => ({ umbrellaBrandId: null, ...brand })),
  venueBrands: groupM.venueBrands.map((link) => ({ ...link, endsOn: null })),
};

test('group M of ticket 08 gets its suppliers and what is agreed with them, and nothing twice', () => {
  const missing = findMissingPart(OLD, groupM);

  expect(missing).toEqual({ users: [], stockItems: [], suppliers: groupM.suppliers, agreedPrices: groupM.agreedPrices });
  expect(findMissingPart({ ...OLD, suppliers: groupM.suppliers ?? [], agreedPrices: groupM.agreedPrices ?? [] }, groupM)).toBeUndefined();
});

test('everybody and everything that an agreed price names is there, and only goods are bought', () => {
  const suppliers = new Set(groupM.suppliers?.map(({ id }) => id));
  const goods = new Set(groupM.stockItems.filter(({ kind }) => kind !== 'preparation').map(({ id }) => id));

  for (const { supplierId, stockItemId } of groupM.agreedPrices ?? []) {
    expect(suppliers).toContain(supplierId);
    expect(goods).toContain(stockItemId);
  }
});
