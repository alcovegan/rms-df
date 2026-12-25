import { useEffect, useSyncExternalStore } from 'react';

import { PageHeading } from '@/components/PageHeading.tsx';

import { isComplete } from './ask-stock.ts';
import { ChoicesTrouble } from './ChoicesTrouble.tsx';
import type { DocumentForm, FormState } from './document-form.ts';
import { documentForms } from './document-forms.ts';
import { DocumentFields } from './DocumentFields.tsx';
import type { DocumentKind } from './entered-document.ts';
import { RecordedDocument } from './RecordedDocument.tsx';
import { documentTexts } from './texts.ts';
import { useChoices } from './use-choices.ts';
import { useSuggestedWarehouse } from './use-suggested-warehouse.ts';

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
    <>
      <PageHeading explanation={formState.phase.name === 'editing' && explanation}>{heading}</PageHeading>
      {formState.phase.name === 'recorded' ? (
        <RecordedDocument kind={kind} {...formState.phase} onNext={form.startNext} />
      ) : (
        <OpenDocument kind={kind} form={form} formState={formState} />
      )}
    </>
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
  useSuggestedWarehouse(form.suggestWarehouse, choices);

  if (choices && isComplete(choices)) {
    return <DocumentFields kind={kind} form={form} formState={formState} choices={choices} />;
  }
  return (
    <ChoicesTrouble state={state} isGroupMissing={choices !== undefined}>
      {phase.name === 'unknown' && documentTexts[kind].unknownWithoutForm}
    </ChoicesTrouble>
  );
}
