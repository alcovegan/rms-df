import { personalForms } from '../forms/personal-forms.ts';
import { askClock } from '../stock/ask-stock.ts';
import { rememberWarehouse } from '../stock/remembered-warehouse.ts';
import type { ShownCount } from './ask-count.ts';
import { type CountForm, createCountForm, sendCount } from './count-form.ts';

/** Another person records something rarely, and a warehouse with hundreds of items is a lot for the mobile internet. */
export const USUAL_PAUSE_MS = 15_000;

export const countFormOf = personalForms((common) => createCountForm({ ...common, send: (sent) => sendCount(fetch, sent), askClock: () => askClock(fetch) }));
/** TEMPORARY, ticket 18, step C: the form of nobody, only an earlier test still asks for it. */
export const countForm = countFormOf(undefined);

/** The form and «Склад» open with this warehouse. What was typed for any of them stays where it is. */
export function beginWith(warehouseId: string, form: CountForm = countForm): void {
  rememberWarehouse(warehouseId);
  form.chooseWarehouse(warehouseId);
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
