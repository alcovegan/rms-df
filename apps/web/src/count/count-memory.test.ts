import { expect, test } from 'vitest';

import { beginWith, countFormOf } from './count-memory.ts';

test('the way from a result leads to the warehouse of that count, and what was typed anywhere stays', () => {
  const countForm = countFormOf('anna');
  countForm.chooseWarehouse('coffee');
  countForm.changeQuantity('oil', '1');
  countForm.chooseWarehouse('pizza');
  countForm.changeQuantity('oil', '2');

  beginWith('coffee', countForm);

  expect(countForm.getState().entered).toMatchObject({ warehouseId: 'coffee', quantities: { coffee: { oil: '1' }, pizza: { oil: '2' } } });
});
