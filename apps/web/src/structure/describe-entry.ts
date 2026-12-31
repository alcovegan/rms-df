import type { JournalEntry } from '../journal/ask-journal.ts';
import { entryTexts } from './texts.ts';

type AddedEntry = Extract<JournalEntry, { readonly action: 'structure_added' }>;
type Change = Extract<JournalEntry, { readonly action: 'structure_changed' }>['changes'][number];

/** What something new was added with, a line for each. */
export function describeAddedDetails({ kind, cityName, address, brandNames, warehouseName, umbrellaBrandName, venueName }: Omit<AddedEntry, 'id' | 'at' | 'userName' | 'action' | 'lines'>): string[] {
  const place = kind === 'warehouse' ? (venueName ?? entryTexts.wholeGroup) : [cityName, address].filter(Boolean).join(', ');
  return [
    place,
    brandNames ? `${entryTexts.brands}: ${brandNames.join(', ')}` : '',
    warehouseName ? `${entryTexts.warehouse}: ${warehouseName}` : '',
    umbrellaBrandName ? `${entryTexts.umbrella}: ${umbrellaBrandName}` : '',
  ].filter((text) => text !== '');
}

/** «Название исправлено: было «Кофейня», стало «Кофейня на Мира»». */
export function describeChange({ field, from, to }: Change): string {
  const { changed, was, became } = entryTexts.changes[field];
  return `${changed}: ${from === null ? entryTexts.wasNone : `${was} «${from}»`}, ${to === null ? entryTexts.isNone : `${became} «${to}»`}`;
}
