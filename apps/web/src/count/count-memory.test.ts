import { expect, test } from 'vitest';

import { beginWith, countForm } from './count-memory.ts';

test('the way from a result leads to the warehouse of that count, and what was typed anywhere stays', () => {
  countForm.chooseWarehouse('coffee');
  countForm.changeQuantity('oil', '1');
  countForm.chooseWarehouse('pizza');
  countForm.changeQuantity('oil', '2');

  beginWith('coffee');

  expect(countForm.getState().entered).toMatchObject({ warehouseId: 'coffee', quantities: { coffee: { oil: '1' }, pizza: { oil: '2' } } });
});
