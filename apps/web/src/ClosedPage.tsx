import { LockKeyhole } from 'lucide-react';

import { AppLink } from '@/components/AppLink.tsx';
import { PageHeading } from '@/components/PageHeading.tsx';
import { Card } from '@/components/ui/card.tsx';
import { mainButton } from '@/lib/button-look.ts';

import type { Opening } from './pages.ts';
import { closedTexts } from './texts.ts';

interface ClosedPageProps {
  readonly reason: Exclude<Opening, 'open'>;
  /** The first page that is open to this person. */
  readonly first: { readonly name: string; readonly address: string };
}

/** In the place of a page that the role of the person does not open. Nothing is wrong, and nobody is asked anything. */
export function ClosedPage({ reason, first }: ClosedPageProps) {
  const { heading, explanation } = closedTexts[reason];
  return (
    <>
      <PageHeading>{heading}</PageHeading>
      <Card className="gap-5 p-4 shadow-card ring-0 sm:p-5">
        <div className="flex items-start gap-3">
          <LockKeyhole aria-hidden className="mt-0.5 size-5 shrink-0" />
          <p className="min-w-0 text-base leading-snug text-pretty">{explanation}</p>
        </div>
        <AppLink href={first.address} className={`${mainButton} sm:self-start`}>
          {closedTexts.open} «{first.name}»
        </AppLink>
      </Card>
    </>
  );
}
