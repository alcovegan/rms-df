import { type PersonalForm, personalForms } from '../forms/personal-forms.ts';
import { askClock } from './ask-stock.ts';
import { createDocumentForm, type DocumentForm } from './document-form.ts';
import type { DocumentKind } from './entered-document.ts';
import { sendDocument } from './send-document.ts';

function formOf(kind: DocumentKind): PersonalForm<DocumentForm> {
  return personalForms((common) =>
    createDocumentForm({
      ...common,
      storageKey: `rms:draft:${kind}`,
      send: (sent) => sendDocument(fetch, kind, sent),
      askClock: () => askClock(fetch),
    }),
  );
}

/** A receipt and an opening balance are two drafts: one may wait while the other one is written. */
export const documentFormOf: Readonly<Record<DocumentKind, PersonalForm<DocumentForm>>> = {
  goods_receipt: formOf('goods_receipt'),
  stocktake: formOf('stocktake'),
};
