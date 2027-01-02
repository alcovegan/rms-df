import { FileQuestionMark } from 'lucide-react';
import { useEffect, useSyncExternalStore } from 'react';

import { CORRECTION_ADDRESS, JOURNAL_ADDRESS } from '@/addresses.ts';
import { AppLink } from '@/components/AppLink.tsx';
import { ConnectionNotice } from '@/components/ConnectionNotice.tsx';
import { EmptyCard } from '@/components/EmptyCard.tsx';
import { LoadingCard } from '@/components/LoadingCard.tsx';
import { PageHeading } from '@/components/PageHeading.tsx';
import { usePersonalForm } from '@/forms/personal-forms.ts';
import { mainButton } from '@/lib/button-look.ts';
import { decodeId } from '@/lib/decode-id.ts';
import { useIsHeld } from '@/lib/held.ts';
import { cn } from '@/lib/utils.ts';
import { useRights } from '@/session/person-context.ts';
import { useAddress } from '@/use-address.ts';
import { useOpens } from '@/use-opens.ts';

import { type CorrectionForm, correctionFormOf, type CorrectionFormState } from './correction-form.ts';
import { CorrectionFields } from './CorrectionFields.tsx';
import { RecordedCorrection } from './RecordedCorrection.tsx';
import { mayCorrect } from './may-correct.ts';
import { correctionFate, correctionTexts, findInJournal, nothingToCorrect } from './texts.ts';
import { useDocument } from './use-document.ts';

export function CorrectionPage() {
  const documentId = decodeId(useAddress().slice(CORRECTION_ADDRESS.length + 1));
  // Another document is another page: nothing of this one may stay.
  return <DocumentCorrection key={documentId} documentId={documentId} />;
}

function DocumentCorrection({ documentId }: { readonly documentId: string }) {
  const form = usePersonalForm(correctionFormOf, documentId);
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
  const { may } = useRights();
  const isHeld = useIsHeld();

  if (document === null) return <NothingToCorrect reason="unknown" />;
  if (document?.kind === 'cooking' || document?.kind === 'stock_count') return <NothingToCorrect reason={document.kind} />;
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
  // They see the document and may not correct it there. What was typed while they still could stays in sight.
  const isClosed = !mayCorrect(may, document.kind, document.venueId);
  if (isClosed && !isHeld && phase.name === 'editing' && Object.keys(formState.entered.prices).length === 0) return <NothingToCorrect reason="closed" />;
  return <CorrectionFields form={form} formState={formState} document={document} now={now} isClosed={isClosed} />;
}

function NothingToCorrect({ reason }: { readonly reason: keyof typeof nothingToCorrect }) {
  const { heading, explanation } = nothingToCorrect[reason];
  const hasJournal = useOpens()(JOURNAL_ADDRESS);
  return (
    <>
      <EmptyCard Icon={FileQuestionMark} heading={heading}>
        {explanation} {reason === 'unknown' && hasJournal && findInJournal}
      </EmptyCard>
      <AppLink href={JOURNAL_ADDRESS} className={cn(mainButton, 'sm:self-center')}>
        {correctionTexts.openJournal}
      </AppLink>
    </>
  );
}
