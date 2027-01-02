import { FileQuestionMark } from 'lucide-react';

import { type Grouping, MORNING_ADDRESS } from '@/addresses.ts';
import { AppLink } from '@/components/AppLink.tsx';
import { BackLink } from '@/components/BackLink.tsx';
import { ConnectionNotice } from '@/components/ConnectionNotice.tsx';
import { EmptyCard } from '@/components/EmptyCard.tsx';
import { LoadingCard } from '@/components/LoadingCard.tsx';
import { PageHeading } from '@/components/PageHeading.tsx';
import { mainButton } from '@/lib/button-look.ts';
import type { QuestionView } from '@/lib/use-question.ts';
import { cn } from '@/lib/utils.ts';
import { useRights } from '@/session/person-context.ts';

import type { Morning } from './ask-morning.ts';
import { partsOf } from './parts.ts';
import { partTexts, unknownPartTexts } from './texts.ts';

interface InsteadOfPartProps {
  readonly grouping: Grouping;
  /** The answer, which does not have the part. */
  readonly view: Pick<QuestionView<Morning>, 'state' | 'data'>;
  readonly heading: string;
  readonly loading: string;
}

/** In the place of a page about a part of the group: nobody knows it yet, or there is none. */
export function InsteadOfPart({ grouping, view: { state, data }, heading, loading }: InsteadOfPartProps) {
  const isDown = state === 'server-down' || state === 'database-down';
  // An older answer may not have it yet, and an earlier server tells nothing about parts at all.
  const isUnknown = state === 'answered' && data !== undefined && partsOf(data, grouping) !== undefined;
  const unknown = unknownPartTexts[grouping];
  const isWholeGroup = useRights().mayForAll('cost');
  const all = isWholeGroup ? partTexts.wholeGroup : partTexts.ownVenues;
  return (
    <>
      <div>
        {!isUnknown && <BackLink href={MORNING_ADDRESS}>{all}</BackLink>}
        <PageHeading>{heading}</PageHeading>
      </div>
      <div aria-live="polite" className="empty:hidden">
        {isDown && <ConnectionNotice state={state} />}
      </div>
      {isUnknown && (
        <>
          <EmptyCard Icon={FileQuestionMark} heading={unknown.heading}>
            {isWholeGroup ? unknown.explanation : unknown.inOwnVenues}
          </EmptyCard>
          <AppLink href={MORNING_ADDRESS} className={cn(mainButton, 'sm:self-start')}>
            {all}
          </AppLink>
        </>
      )}
      {!isUnknown && !isDown && <LoadingCard text={loading} />}
    </>
  );
}
