import { formatPhone, readPhone } from '@rms/domain';
import { KeyRound } from 'lucide-react';
import { type SubmitEvent, useEffect, useState } from 'react';

import { MORNING_ADDRESS, SIGN_IN_ADDRESS } from '@/addresses.ts';
import { ConnectionNotice } from '@/components/ConnectionNotice.tsx';
import { PasswordField, PhoneField } from '@/components/fields.tsx';
import { InfoCard } from '@/components/InfoCard.tsx';
import { PageHeading } from '@/components/PageHeading.tsx';
import { Card } from '@/components/ui/card.tsx';
import type { Trouble } from '@/forms/send.ts';
import { findUnsent } from '@/forms/written.ts';
import { mainButton } from '@/lib/button-look.ts';
import { openStorage } from '@/lib/storage.ts';
import { cn } from '@/lib/utils.ts';
import { signIn } from '@/session/ask-session.ts';
import type { SessionState } from '@/session/session.ts';
import { session } from '@/session/use-session.ts';
import { openAddress } from '@/use-address.ts';

import { describeWait, signInTexts as texts } from './texts.ts';
import { useWait } from './use-wait.ts';

/** In the place of every page while nobody is signed in. The address stays, so afterwards the wanted page is there. */
export function SignInPage({ ended, trouble: sessionTrouble }: Pick<SessionState, 'ended' | 'trouble'>) {
  // Usually it is the same person who comes back.
  const [phone, setPhone] = useState(() => (ended?.phone ? formatPhone(ended.phone) : ''));
  const [password, setPassword] = useState('');
  const [isSending, setSending] = useState(false);
  const [isWrong, setWrong] = useState(false);
  const [isChecked, setChecked] = useState(false);
  const [trouble, setTrouble] = useState<Trouble>();
  const wait = useWait();
  /** Only this number has to wait. */
  const [waitingPhone, setWaitingPhone] = useState<string>();
  const isWaiting = wait.seconds !== undefined && waitingPhone === readPhone(phone);
  const [hasDraft] = useState(() => ended !== undefined && findUnsent(openStorage('sessionStorage'), ended.id).length > 0);
  useEffect(() => {
    // Without a returned value: newer browsers return a promise, and React would take it for a cleanup.
    window.scrollTo(0, 0);
  }, []);

  const change = (set: (text: string) => void) => (text: string) => {
    set(text);
    setWrong(false);
  };
  const enter = async (): Promise<void> => {
    setSending(true);
    setWrong(false);
    setTrouble(undefined);
    const outcome = await signIn(fetch, { phone, password });
    setSending(false);
    switch (outcome.state) {
      case 'signed-in':
        if (window.location.pathname === SIGN_IN_ADDRESS) openAddress(MORNING_ADDRESS);
        session.begin(outcome.person);
        return;
      case 'wait':
        setWaitingPhone(readPhone(phone));
        wait.begin(outcome.seconds);
        return;
      case 'server-down':
      case 'database-down':
        setTrouble(outcome.state);
        return;
      default:
        setWrong(true);
    }
  };
  const submit = (event: SubmitEvent): void => {
    event.preventDefault();
    if (isSending || isWaiting) return;
    setChecked(true);
    if (phone.trim() !== '' && password !== '') void enter();
  };

  const shownTrouble = trouble ?? sessionTrouble;
  return (
    <>
      <PageHeading>{texts.heading}</PageHeading>
      {ended && <InfoCard Icon={KeyRound}>{hasDraft ? texts.kept : texts.again}</InfoCard>}
      <div aria-live="polite" className="empty:hidden">
        {shownTrouble && <ConnectionNotice state={shownTrouble}>{(phone !== '' || password !== '') && texts.stays}</ConnectionNotice>}
      </div>
      <Card className="p-4 shadow-card ring-0 sm:p-5">
        {/* A real form: the password manager of the phone looks for one. */}
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <div className="grid items-start gap-4 md:grid-cols-2">
            <PhoneField
              label={texts.phone}
              name="username"
              autoComplete="username"
              value={phone}
              mistake={isChecked && phone.trim() === '' ? texts.noPhone : undefined}
              onValue={change(setPhone)}
            />
            <PasswordField
              label={texts.password}
              autoComplete="current-password"
              value={password}
              mistake={isChecked && password === '' ? texts.noPassword : undefined}
              onValue={change(setPassword)}
              show={texts.show}
              hide={texts.hide}
            />
          </div>
          <p aria-live="polite" className="px-1 text-[15px] font-medium text-bad empty:hidden">
            {isWaiting && wait.seconds !== undefined ? describeWait(wait.seconds) : isWrong && texts.wrong}
          </p>
          <div className="flex flex-col gap-x-6 gap-y-3 sm:flex-row sm:items-center">
            <button type="submit" disabled={isSending || isWaiting} className={cn(mainButton, 'sm:min-w-48')}>
              {isSending ? texts.entering : texts.enter}
            </button>
            <p className="px-1 text-[15px] text-pretty text-muted-foreground">{texts.forgotten}</p>
          </div>
        </form>
      </Card>
    </>
  );
}
