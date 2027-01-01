import { FileQuestionMark, LockKeyhole } from 'lucide-react';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';

import { EMPLOYEES_ADDRESS, employeeLinkAddress } from '@/addresses.ts';
import { AppLink } from '@/components/AppLink.tsx';
import { BackLink } from '@/components/BackLink.tsx';
import { ConnectionNotice } from '@/components/ConnectionNotice.tsx';
import { EmptyCard } from '@/components/EmptyCard.tsx';
import { InfoCard } from '@/components/InfoCard.tsx';
import { LoadingCard } from '@/components/LoadingCard.tsx';
import { PageHeading } from '@/components/PageHeading.tsx';
import { usePersonalForm } from '@/forms/personal-forms.ts';
import { RecordedCard } from '@/forms/RecordedCard.tsx';
import type { Refusal, Trouble } from '@/forms/send.ts';
import { mainButton, secondButton } from '@/lib/button-look.ts';
import { usePerson } from '@/session/person-context.ts';
import { openAddress } from '@/use-address.ts';

import { describeGivingTrouble } from './describe-giving-trouble.ts';
import type { PersonBody } from './entered-person.ts';
import { giveLink } from './given-link.ts';
import { personFormOf } from './person-form.ts';
import { PersonFields } from './PersonFields.tsx';
import { employeesTexts, personFate, personFormTexts as texts, unknownPersonTexts } from './texts.ts';
import { useEmployees } from './use-employees.ts';

/** Adds a person or corrects one. Only an owner may do either. */
export function PersonFormPage({ id }: { readonly id: string | undefined }) {
  const person = usePerson();
  return (
    <>
      <div>
        <BackLink href={EMPLOYEES_ADDRESS}>{employeesTexts.toEmployees}</BackLink>
        <PageHeading explanation={id === undefined && person.isOwner && texts.newExplanation}>{id === undefined ? texts.newHeading : texts.correctionHeading}</PageHeading>
      </div>
      {person.isOwner ? <FormOf id={id} ownerId={person.id} /> : <InfoCard Icon={LockKeyhole}>{texts.onlyOwner}</InfoCard>}
    </>
  );
}

type Giving = { readonly state: 'giving' } | { readonly state: 'failed'; readonly problem: Trouble | Refusal };

function FormOf({ id, ownerId }: { readonly id: string | undefined; readonly ownerId: string }) {
  const form = usePersonalForm(personFormOf, id);
  const formState = useSyncExternalStore(form.subscribe, form.getState);
  useEffect(() => form.open(), [form]);
  const { phase } = formState;
  const { state, data } = useEmployees(phase.name === 'recorded' || (phase.name === 'editing' && phase.refusal !== undefined));
  const employee = data?.users.find((one) => one.id === id);
  const [giving, setGiving] = useState<Giving>({ state: 'giving' });
  const isOpen = useRef(false);
  useEffect(() => {
    isOpen.current = true;
    return () => void (isOpen.current = false);
  }, []);

  const give = async ({ id: newId, name }: PersonBody): Promise<void> => {
    if (newId === undefined) return;
    setGiving({ state: 'giving' });
    const problem = await giveLink(fetch, ownerId, { id: newId, name, access: 'none' });
    // Whoever has left meanwhile is not taken away from where they are.
    if (!isOpen.current) return;
    if (problem === undefined) openAddress(employeeLinkAddress(newId));
    else setGiving({ state: 'failed', problem });
  };
  const send = async (): Promise<void> => {
    await form.send(employee);
    const { phase: next } = form.getState();
    if (next.name === 'recorded') await give(next.sent.body);
  };

  if (phase.name === 'recorded') return <Recorded body={phase.sent.body} giving={giving} onGive={() => void give(phase.sent.body)} />;
  if (data && (id === undefined || employee)) return <PersonFields id={id} form={form} formState={formState} employee={employee} users={data.users} onSend={() => void send()} />;
  if (state === 'server-down' || state === 'database-down') {
    return (
      <div aria-live="polite">
        <ConnectionNotice state={state}>{phase.name === 'unknown' && personFate.unknownWithoutForm}</ConnectionNotice>
      </div>
    );
  }
  if (data && state === 'answered') {
    return (
      <EmptyCard Icon={FileQuestionMark} heading={unknownPersonTexts.heading}>
        {unknownPersonTexts.explanation}
      </EmptyCard>
    );
  }
  return <LoadingCard text={employeesTexts.loading} />;
}

interface RecordedProps {
  readonly body: PersonBody;
  /** Only for somebody new: their link comes next by itself. */
  readonly giving: Giving;
  readonly onGive: () => void;
}

function Recorded({ body: { id, name }, giving, onGive }: RecordedProps) {
  const isGiving = giving.state === 'giving';
  const toEmployees = (look: string) => (
    <AppLink href={EMPLOYEES_ADDRESS} className={look}>
      {employeesTexts.toEmployees}
    </AppLink>
  );
  if (id === undefined) return <RecordedCard heading={`${texts.corrected}: ${name}`} actions={toEmployees(mainButton)} />;
  return (
    <RecordedCard
      heading={`${texts.added}: ${name}`}
      actions={
        <>
          <button type="button" onClick={onGive} disabled={isGiving} className={mainButton}>
            {isGiving ? employeesTexts.giving : employeesTexts.give}
          </button>
          {toEmployees(secondButton)}
        </>
      }
    >
      {giving.state === 'failed' && <p className="text-base text-pretty">{describeGivingTrouble(giving.problem)}</p>}
    </RecordedCard>
  );
}
