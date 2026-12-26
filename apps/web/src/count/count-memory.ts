import { openStorage } from '../lib/storage.ts';
import { askClock } from '../stock/ask-stock.ts';
import { rememberWarehouse } from '../stock/remembered-warehouse.ts';
import type { ShownCount } from './ask-count.ts';
import { createCountForm, sendCount } from './count-form.ts';

/** Another person records something rarely, and a warehouse with hundreds of items is a lot for the mobile internet. */
export const USUAL_PAUSE_MS = 15_000;

/** Lives as long as the tab, like the other forms. */
export const countForm = createCountForm({
  storage: openStorage('sessionStorage'),
  send: (sent) => sendCount(fetch, sent),
  askClock: () => askClock(fetch),
  createId: () => crypto.randomUUID(),
});

/** The form and «Склад» open with this warehouse. What was typed for any of them stays where it is. */
export function beginWith(warehouseId: string): void {
  rememberWarehouse(warehouseId);
  countForm.chooseWarehouse(warehouseId);
}

let recorded: { readonly id: string; readonly count: ShownCount } | undefined;

/** The answer to the count goes along to the page of its result. */
export function rememberRecorded(id: string, count: ShownCount): void {
  recorded = { id, count };
}

/** Undefined for a count that this tab has not recorded last. */
export function findRecorded(id: string): ShownCount | undefined {
  return recorded?.id === id ? recorded.count : undefined;
}
