import { useState } from 'react';

import { STOCK_ADDRESS, warehouseInAddress } from '../addresses.ts';
import { useChosenWarehouse } from './use-chosen-warehouse.ts';

export interface ShownWarehouse {
  /** The one that the address names. Maybe there is no such warehouse. */
  readonly inAddress: string | undefined;
  /** The one that was chosen last. */
  readonly chosenId: string | undefined;
  readonly choose: (warehouseId: string) => void;
}

/** Of the page of the stock: a link may lead to one warehouse, and then the person may choose another one. */
export function useShownWarehouse(): ShownWarehouse {
  const [inAddress, setInAddress] = useState(() => warehouseInAddress(window.location.search));
  const [chosenId, chooseForGood] = useChosenWarehouse();
  const choose = (warehouseId: string): void => {
    chooseForGood(warehouseId);
    setInAddress(undefined);
    // Left in the address, the warehouse before it would come back after a reload.
    window.history.replaceState(null, '', STOCK_ADDRESS);
  };
  return { inAddress, chosenId, choose };
}
