import type { ReactNode } from 'react';

import { ConnectionNotice } from '@/components/ConnectionNotice.tsx';
import { LoadingCard } from '@/components/LoadingCard.tsx';

import { NoGroup } from './NoGroup.tsx';
import { formTexts } from './texts.ts';

interface ChoicesTroubleProps {
  readonly state: 'loading' | 'answered' | 'server-down' | 'database-down';
  /** The lists have come, but something in them is empty. */
  readonly isGroupMissing: boolean;
  /** What a failure means for the form. */
  readonly children?: ReactNode;
}

/** Instead of a form while there is nothing to choose from. */
export function ChoicesTrouble({ state, isGroupMissing, children }: ChoicesTroubleProps) {
  if (state === 'server-down' || state === 'database-down') {
    return (
      <div aria-live="polite">
        <ConnectionNotice state={state}>{children}</ConnectionNotice>
      </div>
    );
  }
  return isGroupMissing ? <NoGroup /> : <LoadingCard text={formTexts.loading} />;
}
