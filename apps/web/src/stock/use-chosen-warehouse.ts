import { useState } from 'react';

import { readRememberedWarehouse, rememberWarehouse } from './remembered-warehouse.ts';

/** The warehouse that was chosen last, in a form or on the page of the stock. */
export function useChosenWarehouse(): readonly [string | undefined, (warehouseId: string) => void] {
  const [chosenId, setChosenId] = useState(readRememberedWarehouse);
  const choose = (warehouseId: string): void => {
    rememberWarehouse(warehouseId);
    setChosenId(warehouseId);
  };
  return [chosenId, choose];
}
