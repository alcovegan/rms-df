import { findPasswordProblem, formatPhone } from '@rms/domain';
import { Link2Off, UserRound } from 'lucide-react';
import { type SubmitEvent, useCallback, useEffect, useState } from 'react';

import { MORNING_ADDRESS } from '@/addresses.ts';
import { AppLink } from '@/components/AppLink.tsx';
import { ConnectionNotice } from '@/components/ConnectionNotice.tsx';
import { EmptyCard } from '@/components/EmptyCard.tsx';
import { PasswordField } from '@/components/fields.tsx';
import { InfoCard } from '@/components/InfoCard.tsx';
import { LoadingCard } from '@/components/LoadingCard.tsx';
import { PageHeading } from '@/components/PageHeading.tsx';
import { Card } from '@/components/ui/card.tsx';
import type { Trouble } from '@/forms/send.ts';
import { mainButton } from '@/lib/button-look.ts';
import { type Memory, useQuestion } from '@/lib/use-question.ts';
import { cn } from '@/lib/utils.ts';
import { acceptInvitation, type InvitedPerson, lookAtInvitation, signIn, type SigningInOutcome } from '@/session/ask-session.ts';
import type { Person } from '@/session/person.ts';
import { session } from '@/session/use-session.ts';
import { openAddress } from '@/use-address.ts';

import { forgetToken, takeToken } from './invitation-token.ts';
import { describeOtherPerson, describeWait, inviteTexts as texts, passwordMistakes } from './texts.ts';
import { useWait } from './use-wait.ts';

/** A link may be cancelled while somebody thinks about a password. */
const USUAL_PAUSE_MS = 15_000;

/** What the link of the owner opens. `person`: whoever is signed in here so far. */
export function InvitePage({ person }: { readonly person: Person | undefined }) {
  const [token, setToken] = useState(takeToken);
  useEffect(() => {
    // Another link in the same tab changes only the part after the `#`, and the page is not loaded again.
    const takeAnother = (): void => setToken(takeToken());
    window.addEventListener('hashchange', takeAnother);
    return () => window.removeEventListener('hashchange', takeAnother);
  }, []);
  return token === undefined ? <Over /> : <OpenInvitation key={token} token={token} person={person} />;
}

function OpenInvitation({ token, person }: Pick<NewPasswordProps, 'token' | 'person'>) {
  const [memory] = useState<Memory<InvitedPerson | null>>(() => ({ data: undefined }));
  const ask = useCallback(() => lookAtInvitation(fetch, token), [token]);
  const { state, data } = useQuestion(memory, ask, USUAL_PAUSE_MS);
  const [isOver, setOver] = useState(false);
  /** From the first sending on, the link may be used up by this very page: then only the answer to the sending counts. */
  const [sentFor, setSentFor] = useState<InvitedPerson>();
  const invited = sentFor ?? data;
  const isDown = state === 'server-down' || state === 'database-down';

  if (isOver || invited === null) return <Over />;
  if (invited) return <NewPassword token={token} person={person} invited={invited} trouble={isDown ? state : undefined} onSend={() => setSentFor(invited)} onOver={() => setOver(true)} />;
  return <div aria-live="polite">{isDown ? <ConnectionNotice state={state} /> : <LoadingCard text={texts.loading} />}</div>;
}

interface NewPasswordProps {
  readonly token: string;
  readonly person: Person | undefined;
  readonly invited: InvitedPerson;
  readonly trouble: Trouble | undefined;
  readonly onSend: () => void;
  readonly onOver: () => void;
}

function NewPassword({ token, person, invited: { name, phone }, trouble: askingTrouble, onSend, onOver }: NewPasswordProps) {
  const [password, setPassword] = useState('');
  const [isSending, setSending] = useState(false);
  const [isChecked, setChecked] = useState(false);
  const [trouble, setTrouble] = useState<Trouble>();
  const wait = useWait();
  const problem = findPasswordProblem(password);

  /** The answer to the first sending may have got lost. Then the link is used up, but the password is set already. */
  const save = async (): Promise<SigningInOutcome> => {
    const outcome = await acceptInvitation(fetch, { token, password });
    return outcome.state === 'over' && trouble !== undefined ? signIn(fetch, { phone, password }) : outcome;
  };
  const send = async (): Promise<void> => {
    onSend();
    setSending(true);
    const outcome = await save();
    setSending(false);
    setTrouble(undefined);
    switch (outcome.state) {
      case 'signed-in':
        forgetToken();
        openAddress(MORNING_ADDRESS);
        session.begin(outcome.person);
        return;
      case 'wait':
        wait.begin(outcome.seconds);
        return;
      case 'server-down':
      case 'database-down':
        setTrouble(outcome.state);
        return;
      default:
        onOver();
    }
  };
  const submit = (event: SubmitEvent): void => {
    event.preventDefault();
    setChecked(true);
    if (!isSending && wait.seconds === undefined && problem === undefined) void send();
  };

  const shownTrouble = trouble ?? askingTrouble;
  return (
    <>
      <PageHeading
        explanation={
          <>
            {texts.signInWith} <span className="num font-medium whitespace-nowrap text-foreground">{formatPhone(phone)}</span>
          </>
        }
      >
        {name}, {texts.choosePassword}
      </PageHeading>
      {person && person.phone !== phone && <InfoCard Icon={UserRound}>{describeOtherPerson(person.name)}</InfoCard>}
      <div aria-live="polite" className="empty:hidden">
        {shownTrouble && <ConnectionNotice state={shownTrouble}>{password !== '' && texts.stays}</ConnectionNotice>}
      </div>
      <Card className="p-4 shadow-card ring-0 sm:p-5">
        <form onSubmit={submit} noValidate className="grid items-start gap-4 md:grid-cols-2">
          {/* For the password manager: otherwise it would not know whose password this is. */}
          <input type="tel" name="username" autoComplete="username" value={phone} readOnly tabIndex={-1} aria-hidden className="sr-only" />
          <PasswordField
            label={texts.password}
            autoComplete="new-password"
            value={password}
            hint={texts.hint}
            mistake={isChecked && problem ? passwordMistakes[problem] : undefined}
            onValue={setPassword}
            show={texts.show}
            hide={texts.hide}
          />
          <p aria-live="polite" className="px-1 text-[15px] font-medium text-bad empty:hidden md:col-span-2">
            {wait.seconds !== undefined && describeWait(wait.seconds)}
          </p>
          <button type="submit" disabled={isSending || wait.seconds !== undefined} className={cn(mainButton, 'sm:justify-self-start md:col-span-2')}>
            {isSending ? texts.saving : texts.save}
          </button>
        </form>
      </Card>
    </>
  );
}

function Over() {
  useEffect(forgetToken, []);
  return (
    <>
      <EmptyCard Icon={Link2Off} heading={texts.over}>
        {texts.askForAnother}
      </EmptyCard>
      {/* «Вход» stands at every address. Whoever is signed in already sees their morning. */}
      <AppLink href={MORNING_ADDRESS} className={cn(mainButton, 'sm:self-center')}>
        {texts.toSignIn}
      </AppLink>
    </>
  );
}
