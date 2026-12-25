import { FileQuestionMark } from 'lucide-react';
import { useEffect, useSyncExternalStore } from 'react';

import { CORRECTION_ADDRESS, JOURNAL_ADDRESS } from '@/addresses.ts';
import { AppLink } from '@/components/AppLink.tsx';
import { ConnectionNotice } from '@/components/ConnectionNotice.tsx';
import { EmptyCard } from '@/components/EmptyCard.tsx';
import { LoadingCard } from '@/components/LoadingCard.tsx';
import { PageHeading } from '@/components/PageHeading.tsx';
import { mainButton } from '@/lib/button-look.ts';
import { cn } from '@/lib/utils.ts';
import { isComplete } from '@/stock/ask-stock.ts';
import { ChoicesTrouble } from '@/stock/ChoicesTrouble.tsx';
import { useChoices } from '@/stock/use-choices.ts';
import { useAddress } from '@/use-address.ts';

import { type CorrectionForm, correctionFormOf, type CorrectionFormState } from './correction-form.ts';
import { CorrectionFields } from './CorrectionFields.tsx';
import { RecordedCorrection } from './RecordedCorrection.tsx';
import { correctionFate, correctionTexts, nothingToCorrect } from './texts.ts';
import { useDocument } from './use-document.ts';

export function CorrectionPage() {
  const documentId = decodeId(useAddress().slice(CORRECTION_ADDRESS.length + 1));
  // Another document is another page: nothing of this one may stay.
  return <DocumentCorrection key={documentId} documentId={documentId} />;
}

function decodeId(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    // Not even an address. The server does not know such a document either.
    return text;
  }
}

function DocumentCorrection({ documentId }: { readonly documentId: string }) {
  const form = correctionFormOf(documentId);
  const formState = useSyncExternalStore(form.subscribe, form.getState);
  useEffect(() => form.open(), [form]);
  const { phase } = formState;

  return (
    <>
      <PageHeading explanation={phase.name === 'editing' && correctionTexts.explanation}>{correctionTexts.heading}</PageHeading>
      {phase.name === 'recorded' ? (
        <RecordedCorrection items={phase.items} />
      ) : (
        <OpenCorrection documentId={documentId} form={form} formState={formState} />
      )}
    </>
  );
}

interface OpenCorrectionProps {
  readonly documentId: string;
  readonly form: CorrectionForm;
  readonly formState: CorrectionFormState;
}

function OpenCorrection({ documentId, form, formState }: OpenCorrectionProps) {
  const { phase } = formState;
  const refusal = phase.name === 'editing' ? phase.refusal : undefined;
  const { state, document, now } = useDocument(documentId, refusal === 'changed_meanwhile');
  const lists = useChoices(refusal === 'user_unknown');

  if (document === null) return <NothingToCorrect reason="unknown" />;
  if (document?.kind === 'cooking') return <NothingToCorrect reason="cooking" />;
  if (!document) {
    if (state === 'server-down' || state === 'database-down') {
      return (
        <div aria-live="polite">
          <ConnectionNotice state={state}>{phase.name === 'unknown' && correctionFate.unknownWithoutForm}</ConnectionNotice>
        </div>
      );
    }
    return <LoadingCard text={correctionTexts.loading} />;
  }
  const { choices } = lists;
  if (choices && isComplete(choices)) return <CorrectionFields form={form} formState={formState} document={document} now={now} choices={choices} />;
  return (
    <ChoicesTrouble state={lists.state} isGroupMissing={choices !== undefined}>
      {phase.name === 'unknown' && correctionFate.unknownWithoutForm}
    </ChoicesTrouble>
  );
}

function NothingToCorrect({ reason }: { readonly reason: keyof typeof nothingToCorrect }) {
  const { heading, explanation } = nothingToCorrect[reason];
  return (
    <>
      <EmptyCard Icon={FileQuestionMark} heading={heading}>
        {explanation}
      </EmptyCard>
      <AppLink href={JOURNAL_ADDRESS} className={cn(mainButton, 'sm:self-center')}>
        {correctionTexts.openJournal}
      </AppLink>
    </>
  );
}
