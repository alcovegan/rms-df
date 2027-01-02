import { formatPhone, ROLES } from '@rms/domain';
import { KeyRound, TriangleAlert } from 'lucide-react';
import { useState } from 'react';

import { EMPLOYEES_ADDRESS, MORNING_ADDRESS } from '@/addresses.ts';
import { AppLink } from '@/components/AppLink.tsx';
import { ConnectionNotice } from '@/components/ConnectionNotice.tsx';
import { Notice } from '@/components/Notice.tsx';
import { PageHeading } from '@/components/PageHeading.tsx';
import { Card } from '@/components/ui/card.tsx';
import type { Trouble } from '@/forms/send.ts';
import { findUnsent } from '@/forms/written.ts';
import { mainButton, secondButton } from '@/lib/button-look.ts';
import { openStorage } from '@/lib/storage.ts';
import { cn } from '@/lib/utils.ts';
import { signOut } from '@/session/ask-session.ts';
import { usePerson } from '@/session/person-context.ts';
import { initialsOf, type Person, type PlacedRole, readAccess } from '@/session/person.ts';
import { session } from '@/session/use-session.ts';
import { openAddress } from '@/use-address.ts';

import { describeUnsent, meTexts as texts, noRoleText, roleTexts } from './texts.ts';

/** Who is signed in, and the way out. */
export function MePage() {
  const { id, name, position, phone, access } = usePerson();
  const [unsent, setUnsent] = useState<readonly string[]>([]);
  const [isLeaving, setLeaving] = useState(false);
  const [trouble, setTrouble] = useState<Trouble>();

  const leave = async (): Promise<void> => {
    setLeaving(true);
    setTrouble(undefined);
    const outcome = await signOut(fetch);
    setLeaving(false);
    if (outcome !== 'signed-out') {
      setTrouble(outcome);
      return;
    }
    // Whoever comes next begins with the morning and not with the page of somebody else.
    openAddress(MORNING_ADDRESS);
    session.end();
  };
  const askOrLeave = (): void => {
    const waiting = findUnsent(openStorage('sessionStorage'), id);
    setUnsent(waiting);
    if (waiting.length === 0) void leave();
  };

  return (
    <>
      <PageHeading>{texts.heading}</PageHeading>
      <div aria-live="polite" className="flex flex-col gap-3 empty:hidden">
        {trouble && <ConnectionNotice state={trouble}>{texts.notOut}</ConnectionNotice>}
        {unsent.length > 0 && (
          <Notice Icon={TriangleAlert} heading={describeUnsent(unsent)}>
            <div className="flex flex-col gap-2 sm:flex-row">
              <button type="button" onClick={() => void leave()} disabled={isLeaving} className={mainButton}>
                {isLeaving ? texts.signingOut : texts.signOutAnyway}
              </button>
              <button type="button" onClick={() => setUnsent([])} className={secondButton}>
                {texts.stay}
              </button>
            </div>
          </Notice>
        )}
      </div>
      {!access && <NoRole />}
      <Card className="gap-5 p-4 shadow-card ring-0 sm:p-5">
        <div className="flex items-center gap-4">
          <span aria-hidden className="flex size-14 shrink-0 items-center justify-center rounded-full bg-hero text-xl font-semibold tracking-tight text-hero-foreground">
            {initialsOf(name)}
          </span>
          <div className="flex min-w-0 flex-col gap-0.5 wrap-anywhere">
            <h2 className="text-xl leading-snug font-medium tracking-tight">{name}</h2>
            <p className="text-[15px] text-muted-foreground">{position}</p>
            <p className="num text-[15px]">{phone === null ? texts.noPhone : formatPhone(phone)}</p>
          </div>
        </div>
        {access && <OwnRoles access={access} />}
        <div className="flex flex-col gap-2 sm:flex-row">
          <AppLink href={EMPLOYEES_ADDRESS} className={secondButton}>
            {texts.employees}
          </AppLink>
          <button type="button" onClick={askOrLeave} disabled={isLeaving || unsent.length > 0} className={secondButton}>
            {isLeaving ? texts.signingOut : texts.signOut}
          </button>
        </div>
      </Card>
    </>
  );
}

/** What the person may do, and where: each role with its own places. */
function OwnRoles({ access }: { readonly access: NonNullable<Person['access']> }) {
  return (
    <ul className="flex flex-col">
      {readAccess(access).roles.map((role) => (
        <li key={role.role} className="border-t py-4 last:pb-0">
          <OwnRole role={role} />
        </li>
      ))}
    </ul>
  );
}

function OwnRole({ role: { role, wholeGroup, cities, venues } }: { readonly role: PlacedRole }) {
  const names = (places: readonly { readonly name: string }[]) => places.map(({ name }) => name).join(', ');
  const hasCities = cities.length > 0;
  return (
    <dl className="grid gap-x-8 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
      <Fact name={texts.role} value={ROLES[role]} />
      {wholeGroup && <Fact name={texts.place} value={capitalize(roleTexts.everywhere)} />}
      {hasCities && <Fact name={texts.place} value={names(cities)} />}
      {venues.length > 0 && !wholeGroup && <Fact name={hasCities ? texts.venues : texts.place} value={names(venues)} />}
    </dl>
  );
}

function capitalize(text: string): string {
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}`;
}

function Fact({ name, value }: { readonly name: string; readonly value: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-sm text-muted-foreground">{name}</dt>
      <dd className="text-base leading-snug wrap-anywhere">{value}</dd>
    </div>
  );
}

/** Nothing else is open to them, so this page has to say what to do. With a role the page that they wanted opens by itself. */
function NoRole() {
  const [answer, setAnswer] = useState<'asking' | 'still' | Trouble>();
  const check = async (): Promise<void> => {
    if (answer === 'asking') return;
    setAnswer('asking');
    const { trouble } = await session.check();
    setAnswer(trouble ?? 'still');
  };
  return (
    <>
      <div aria-live="polite" className="empty:hidden">
        {(answer === 'server-down' || answer === 'database-down') && <ConnectionNotice state={answer} />}
      </div>
      <Card className="gap-4 p-4 shadow-card ring-0 sm:p-5">
        <div className="flex items-start gap-3">
          <KeyRound aria-hidden className="mt-1 size-5 shrink-0" />
          <div className="flex min-w-0 flex-col gap-1">
            <h2 className="text-xl leading-snug font-medium tracking-tight">{noRoleText.heading}</h2>
            <p className="text-base leading-snug text-pretty">{noRoleText.explanation}</p>
            <p aria-live="polite" className="text-[15px] text-muted-foreground empty:hidden">
              {answer === 'still' && noRoleText.still}
            </p>
          </div>
        </div>
        {/* Not `disabled`: the focus would be lost. A second press asks nothing. */}
        <button type="button" aria-disabled={answer === 'asking'} onClick={() => void check()} className={cn(mainButton, 'sm:self-start')}>
          {answer === 'asking' ? noRoleText.checking : noRoleText.check}
        </button>
      </Card>
    </>
  );
}
