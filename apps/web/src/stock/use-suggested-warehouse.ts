import { useEffect } from 'react';

import type { Choices } from './ask-stock.ts';
import { readRememberedWarehouse } from './remembered-warehouse.ts';

/** Begins a form with the warehouse that was looked at last, or with the only one. */
export function useSuggestedWarehouse(suggest: (warehouseId: string) => void, choices: Choices | undefined): void {
  useEffect(() => {
    if (!choices) return;
    const remembered = choices.warehouses.find(({ id }) => id === readRememberedWarehouse());
    const only = choices.warehouses.length === 1 ? choices.warehouses[0] : undefined;
    const suggested = remembered ?? only;
    if (suggested) suggest(suggested.id);
  }, [suggest, choices]);
}
