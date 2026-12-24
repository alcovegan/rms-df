import { useEffect, useSyncExternalStore } from 'react';

import { ConnectionNotice } from '@/components/ConnectionNotice.tsx';
import { LoadingCard } from '@/components/LoadingCard.tsx';

import { isComplete } from './ask-stock.ts';
import type { DocumentForm, FormState } from './document-form.ts';
import { documentForms } from './document-forms.ts';
import { DocumentFields } from './DocumentFields.tsx';
import type { DocumentKind } from './entered-document.ts';
import { NoGroup } from './NoGroup.tsx';
import { RecordedDocument } from './RecordedDocument.tsx';
import { readRememberedWarehouse } from './remembered-warehouse.ts';
import { documentTexts, formTexts } from './texts.ts';
import { useChoices } from './use-choices.ts';

export function ReceiptPage() {
  return <DocumentPage kind="goods_receipt" />;
}

export function OpeningPage() {
  return <DocumentPage kind="stocktake" />;
}

function DocumentPage({ kind }: { readonly kind: DocumentKind }) {
  const form = documentForms[kind];
  const formState = useSyncExternalStore(form.subscribe, form.getState);
  useEffect(() => form.open(), [form]);
  const { heading, explanation } = documentTexts[kind];

  return (
    <main className="flex flex-1 flex-col gap-3 sm:mx-auto sm:w-full sm:max-w-2xl sm:gap-4">
      <div className="flex flex-col gap-1.5 px-2 pt-2 pb-1">
        <h1 className="text-3xl font-medium tracking-tight">{heading}</h1>
        {formState.phase.name === 'editing' && <p className="text-[15px] text-pretty text-muted-foreground">{explanation}</p>}
      </div>
      {formState.phase.name === 'recorded' ? (
        <RecordedDocument kind={kind} {...formState.phase} onNext={form.startNext} />
      ) : (
        <OpenDocument kind={kind} form={form} formState={formState} />
      )}
    </main>
  );
}

interface OpenDocumentProps {
  readonly kind: DocumentKind;
  readonly form: DocumentForm;
  readonly formState: FormState;
}

/** The form itself, as soon as there is something to choose from. */
function OpenDocument({ kind, form, formState }: OpenDocumentProps) {
  const { phase } = formState;
  const refusal = phase.name === 'editing' ? phase.refusal : undefined;
  const { state, choices } = useChoices(refusal === 'user_unknown' || refusal === 'not_found');

  useEffect(() => {
    if (!choices) return;
    const remembered = choices.warehouses.find(({ id }) => id === readRememberedWarehouse());
    const only = choices.warehouses.length === 1 ? choices.warehouses[0] : undefined;
    const suggested = remembered ?? only;
    if (suggested) form.suggestWarehouse(suggested.id);
  }, [form, choices]);

  if (choices && isComplete(choices)) {
    return <DocumentFields kind={kind} form={form} formState={formState} choices={choices} />;
  }
  if (state === 'server-down' || state === 'database-down') {
    return (
      <div aria-live="polite">
        <ConnectionNotice state={state}>{phase.name === 'unknown' && documentTexts[kind].unknownWithoutForm}</ConnectionNotice>
      </div>
    );
  }
  return choices ? <NoGroup /> : <LoadingCard text={formTexts.loading} />;
}
