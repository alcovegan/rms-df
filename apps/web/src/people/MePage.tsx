import { formatPhone } from '@rms/domain';
import { TriangleAlert } from 'lucide-react';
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
import { signOut } from '@/session/ask-session.ts';
import { usePerson } from '@/session/person-context.ts';
import { initialsOf } from '@/session/person.ts';
import { session } from '@/session/use-session.ts';
import { openAddress } from '@/use-address.ts';

import { describeUnsent, meTexts as texts } from './texts.ts';

/** Who is signed in, and the way out. */
export function MePage() {
  const { id, name, position, phone } = usePerson();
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
