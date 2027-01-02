import { formatPhone } from '@rms/domain';
import { useState } from 'react';

import { employeeAddress, employeeLinkAddress, ME_ADDRESS, NEW_EMPLOYEE_ADDRESS } from '@/addresses.ts';
import { AppLink } from '@/components/AppLink.tsx';
import { BackLink } from '@/components/BackLink.tsx';
import { ConnectionNotice } from '@/components/ConnectionNotice.tsx';
import { LoadingCard } from '@/components/LoadingCard.tsx';
import { PageHeading } from '@/components/PageHeading.tsx';
import { Card } from '@/components/ui/card.tsx';
import { mainButton } from '@/lib/button-look.ts';
import { cn } from '@/lib/utils.ts';
import { usePerson, useRights } from '@/session/person-context.ts';
import { openAddress } from '@/use-address.ts';

import type { Employee } from './ask-employees.ts';
import { describeGivingTrouble } from './describe-giving-trouble.ts';
import { giveLink } from './given-link.ts';
import { describeRoles } from './role-words.ts';
import { accessNames, employeesTexts as texts, meTexts } from './texts.ts';
import { useEmployees } from './use-employees.ts';

/** Everybody who works here. Only an owner can change something. */
export function EmployeesPage() {
  const person = usePerson();
  const isWholeGroup = useRights().mayForAll('employees_and_roles');
  const ownerId = person.isOwner ? person.id : undefined;
  const { state, data } = useEmployees();
  const isDown = state === 'server-down' || state === 'database-down';
  return (
    <>
      <div>
        <BackLink href={ME_ADDRESS}>{meTexts.heading}</BackLink>
        <PageHeading explanation={isWholeGroup ? texts.explanation : texts.ownExplanation}>{texts.heading}</PageHeading>
      </div>
      <div aria-live="polite" className="empty:hidden">
        {isDown && <ConnectionNotice state={state}>{data && texts.olderData}</ConnectionNotice>}
      </div>
      {!data && !isDown && <LoadingCard text={texts.loading} />}
      {ownerId !== undefined && (
        <AppLink href={NEW_EMPLOYEE_ADDRESS} className={cn(mainButton, 'sm:self-start')}>
          {texts.add}
        </AppLink>
      )}
      {data && (
        <Card className="gap-0 px-4 py-1 shadow-card ring-0 sm:px-5">
          <ul className="divide-y">
            {data.users.map((employee) => (
              <Row key={employee.id} employee={employee} ownerId={ownerId} />
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}

function Row({ employee, ownerId }: { readonly employee: Employee; readonly ownerId: string | undefined }) {
  const { name, position, phone, isOwner, roles, access } = employee;
  return (
    <li className="flex flex-col gap-x-6 gap-y-1 py-3 md:flex-row md:items-center md:justify-between">
      <div className="flex min-w-0 flex-col gap-0.5 md:flex-1">
        <h2 className="text-[17px] leading-snug font-medium tracking-tight wrap-anywhere">{name}</h2>
        <p className="text-[15px] text-muted-foreground wrap-anywhere">
          {position}
          {isOwner && position.toLowerCase() !== 'владелец' && `, ${texts.owner}`}
        </p>
        {describeRoles(roles).map((text) => (
          <p key={text} className={cn('text-[15px] wrap-anywhere', roles.length === 0 && 'text-muted-foreground')}>
            {text}
          </p>
        ))}
      </div>
      <div className="flex flex-wrap items-baseline gap-x-4 text-[15px] md:w-52 md:flex-col lg:w-64 md:gap-0.5">
        <p className="num">{phone === null ? texts.noPhone : formatPhone(phone)}</p>
        <p className={access === 'active' ? 'text-good' : 'text-muted-foreground'}>{accessNames[access]}</p>
      </div>
      {ownerId !== undefined && <Actions employee={employee} ownerId={ownerId} />}
    </li>
  );
}

const ACTION = 'flex min-h-11 items-center text-[15px] font-medium underline underline-offset-4';

function Actions({ employee, ownerId }: { readonly employee: Employee; readonly ownerId: string }) {
  const { id, name, phone, access } = employee;
  const [isGiving, setGiving] = useState(false);
  const [trouble, setTrouble] = useState<string>();
  const give = async (): Promise<void> => {
    if (isGiving) return;
    setGiving(true);
    setTrouble(undefined);
    const problem = await giveLink(fetch, ownerId, employee);
    setGiving(false);
    if (problem === undefined) openAddress(employeeLinkAddress(id));
    else setTrouble(describeGivingTrouble(problem));
  };
  const giveName = access === 'active' ? texts.giveAnother : texts.give;
  return (
    <div className="flex flex-col md:w-56 md:items-end lg:w-64">
      <div className="flex gap-x-6">
        <AppLink href={employeeAddress(id)} aria-label={`${texts.correct}: ${name}`} className={ACTION}>
          {texts.correct}
        </AppLink>
        {phone !== null && (
          <button type="button" aria-disabled={isGiving} aria-label={`${giveName}: ${name}`} onClick={() => void give()} className={ACTION}>
            {isGiving ? texts.giving : giveName}
          </button>
        )}
      </div>
      <p aria-live="polite" className="text-sm text-pretty text-bad empty:hidden md:text-right">
        {trouble}
      </p>
      {phone === null && <p className="text-sm text-pretty text-muted-foreground md:text-right">{texts.phoneFirst}</p>}
    </div>
  );
}
