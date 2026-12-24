import { openStorage } from '../lib/storage.ts';
import { askClockDifference } from './ask-stock.ts';
import { createDocumentForm, type DocumentForm } from './document-form.ts';
import type { DocumentKind } from './entered-document.ts';
import { sendDocument } from './send-document.ts';

function createForm(kind: DocumentKind): DocumentForm {
  return createDocumentForm({
    storage: openStorage('sessionStorage'),
    storageKey: `rms:draft:${kind}`,
    send: (sent) => sendDocument(fetch, kind, sent),
    askClockDifference: () => askClockDifference(fetch, Date.now),
    now: Date.now,
    createId: () => crypto.randomUUID(),
  });
}

/** A receipt and an opening balance are two drafts: one may wait while the other one is written. */
export const documentForms: Readonly<Record<DocumentKind, DocumentForm>> = {
  goods_receipt: createForm('goods_receipt'),
  stocktake: createForm('stocktake'),
};
