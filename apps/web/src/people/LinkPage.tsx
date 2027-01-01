import { Link2Off } from 'lucide-react';
import { useEffect, useLayoutEffect, useState } from 'react';

import { EMPLOYEES_ADDRESS, invitationLink } from '@/addresses.ts';
import { AppLink } from '@/components/AppLink.tsx';
import { BackLink } from '@/components/BackLink.tsx';
import { EmptyCard } from '@/components/EmptyCard.tsx';
import { PageHeading } from '@/components/PageHeading.tsx';
import { Card } from '@/components/ui/card.tsx';
import { mainButton, secondButton } from '@/lib/button-look.ts';
import { formatMoment } from '@/lib/format.ts';
import { cn } from '@/lib/utils.ts';

import { findGivenLink, forgetGivenLink, type GivenLink } from './given-link.ts';
import { QrCode } from './QrCode.tsx';
import { employeesTexts, linkTexts as texts } from './texts.ts';

/** The link that was just given. Nobody finds it here again: the server tells it once. */
export function LinkPage({ id }: { readonly id: string }) {
  const [link] = useState(() => findGivenLink(id));
  return (
    <>
      <BackLink href={EMPLOYEES_ADDRESS}>{employeesTexts.toEmployees}</BackLink>
      {link ? <Given link={link} /> : <Gone />}
    </>
  );
}

function Gone() {
  return (
    <>
      <EmptyCard Icon={Link2Off} heading={texts.gone}>
        {texts.goneExplanation}
      </EmptyCard>
      <AppLink href={EMPLOYEES_ADDRESS} className={cn(mainButton, 'sm:self-center')}>
        {employeesTexts.toEmployees}
      </AppLink>
    </>
  );
}

function Given({ link }: { readonly link: GivenLink }) {
  const { name, token, expiresAt, hadEarlier, hasPassword } = link;
  const address = invitationLink(window.location.origin, token);
  const [now] = useState(() => new Date());
  const [copying, setCopying] = useState<'copied' | 'failed'>();
  useEffect(() => {
    // Without a returned value: newer browsers return a promise, and React would take it for a cleanup.
    window.scrollTo(0, 0);
  }, []);
  // Before anything else is painted: whoever comes back in the next moment must not find it either. This page has it already.
  useLayoutEffect(() => () => forgetGivenLink(link), [link]);
  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(address);
      setCopying('copied');
    } catch {
      // The browser allows it only over HTTPS, and a person may forbid it.
      setCopying('failed');
    }
  };
  return (
    <>
      <PageHeading explanation={texts.scan}>
        {texts.heading}: {name}
      </PageHeading>
      <Card className="grid items-start gap-5 p-4 shadow-card ring-0 sm:p-5 md:grid-cols-[18rem_minmax(0,1fr)] md:gap-8">
        <div className="flex justify-center">
          <QrCode text={address} name={texts.code} />
        </div>
        <div className="flex min-w-0 flex-col gap-4 text-[15px] leading-relaxed">
          <p className="rounded-2xl border bg-background px-4 py-3 text-base select-all wrap-anywhere">{address}</p>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <button type="button" onClick={() => void copy()} className={mainButton}>
              {copying === 'copied' ? texts.copied : texts.copy}
            </button>
            <AppLink href={EMPLOYEES_ADDRESS} className={secondButton}>
              {employeesTexts.toEmployees}
            </AppLink>
          </div>
          <p aria-live="polite" className="text-bad empty:hidden">
            {copying === 'failed' && texts.copyByHand}
          </p>
          <div className="flex flex-col gap-1.5 text-pretty">
            <p className="font-medium">
              {texts.until} <span className="num">{formatMoment(expiresAt, now)}</span>.
            </p>
            {hadEarlier && <p>{texts.earlierIsOver}</p>}
            {hasPassword && <p>{texts.passwordStays}</p>}
            <p className="text-muted-foreground">{texts.once}</p>
          </div>
        </div>
      </Card>
    </>
  );
}
