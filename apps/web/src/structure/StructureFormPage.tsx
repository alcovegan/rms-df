import { ArrowLeft, FileQuestionMark } from 'lucide-react';
import { useEffect, useSyncExternalStore } from 'react';

import { partInAddress, type PartInAddress, STRUCTURE_ADDRESS } from '@/addresses.ts';
import { AppLink } from '@/components/AppLink.tsx';
import { ConnectionNotice } from '@/components/ConnectionNotice.tsx';
import { EmptyCard } from '@/components/EmptyCard.tsx';
import { LoadingCard } from '@/components/LoadingCard.tsx';
import { PageHeading } from '@/components/PageHeading.tsx';
import { usePersonalForm } from '@/forms/personal-forms.ts';
import { mainButton } from '@/lib/button-look.ts';
import { decodeId } from '@/lib/decode-id.ts';
import { cn } from '@/lib/utils.ts';
import { NoGroup } from '@/stock/NoGroup.tsx';
import { usePeople } from '@/stock/use-people.ts';
import { useAddress } from '@/use-address.ts';

import { findPart } from './entered-structure.ts';
import { RecordedStructure } from './RecordedStructure.tsx';
import { structureFormOf } from './structure-form.ts';
import { StructureFields } from './StructureFields.tsx';
import { correctionHeadings, newExplanations, newHeadings, structureFate, structureFormTexts as texts, unknownPartTexts } from './texts.ts';
import { useStructure } from './use-structure.ts';

export function StructureFormPage() {
  const part = partInAddress(useAddress());
  // `App` opens this page only for such an address.
  if (!part) return undefined;
  const id = part.id === undefined ? undefined : decodeId(part.id);
  // Every kind and every thing has a form of its own.
  return <FormOf key={`${part.kind}/${id ?? ''}`} kind={part.kind} id={id} />;
}

function FormOf({ kind, id }: PartInAddress) {
  const form = usePersonalForm(structureFormOf, kind, id);
  const formState = useSyncExternalStore(form.subscribe, form.getState);
  useEffect(() => form.open(), [form]);
  const { phase } = formState;
  const { state: structureState, data: structure } = useStructure(phase.name === 'recorded' || (phase.name === 'editing' && phase.refusal !== undefined));
  const people = usePeople();
  const isUnknown = structure !== undefined && id !== undefined && findPart(structure, kind, id) === undefined;
  const state = structureState === 'answered' ? people.state : structureState;

  return (
    <>
      <div>
        <AppLink href={STRUCTURE_ADDRESS} className="ml-1 inline-flex min-h-11 items-center gap-1.5 px-1 text-[15px] font-medium text-muted-foreground hover:text-foreground">
          <ArrowLeft aria-hidden className="size-4" />
          {texts.toStructure}
        </AppLink>
        <PageHeading explanation={phase.name === 'editing' && !isUnknown && (id === undefined ? newExplanations[kind] : texts.everywhere)}>
          {(id === undefined ? newHeadings : correctionHeadings)[kind]}
        </PageHeading>
      </div>
      {phase.name === 'recorded' ? (
        <RecordedStructure kind={kind} body={phase.sent.body} isCorrection={id !== undefined} structure={structure} />
      ) : structure && !isUnknown && people.data && people.data.users.length > 0 ? (
        <StructureFields kind={kind} id={id} form={form} formState={formState} users={people.data.users} structure={structure} />
      ) : (
        <Instead state={state} isPartUnknown={structureState === 'answered' && isUnknown} hasNoPeople={people.data?.users.length === 0} isUnsettled={phase.name === 'unknown'} />
      )}
    </>
  );
}

interface InsteadProps {
  readonly state: 'loading' | 'answered' | 'server-down' | 'database-down';
  readonly isPartUnknown: boolean;
  readonly hasNoPeople: boolean;
  /** Something was sent from here, and nobody knows what has become of it. */
  readonly isUnsettled: boolean;
}

/** In the place of the form while something for it is missing. */
function Instead({ state, isPartUnknown, hasNoPeople, isUnsettled }: InsteadProps) {
  if (state === 'server-down' || state === 'database-down') {
    return (
      <div aria-live="polite">
        <ConnectionNotice state={state}>{isUnsettled && structureFate.unknownWithoutForm}</ConnectionNotice>
      </div>
    );
  }
  if (isPartUnknown) {
    return (
      <>
        <EmptyCard Icon={FileQuestionMark} heading={unknownPartTexts.heading}>
          {unknownPartTexts.explanation}
        </EmptyCard>
        <AppLink href={STRUCTURE_ADDRESS} className={cn(mainButton, 'sm:self-start')}>
          {texts.toStructure}
        </AppLink>
      </>
    );
  }
  return hasNoPeople ? <NoGroup /> : <LoadingCard text={texts.loading} />;
}
