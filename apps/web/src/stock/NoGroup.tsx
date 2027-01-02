import { Store } from 'lucide-react';

import { EmptyCard } from '@/components/EmptyCard.tsx';
import { usePerson } from '@/session/person-context.ts';
import { TextWithCommand } from '@/system/TextWithCommand.tsx';

import { noGroupText, noOwnVenuesText } from './texts.ts';

/** There is nothing to choose from. Only an owner can do something about that. */
export function NoGroup() {
  if (!usePerson().isOwner) {
    return (
      <EmptyCard Icon={Store} heading={noOwnVenuesText.heading}>
        {noOwnVenuesText.explanation}
      </EmptyCard>
    );
  }
  return (
    <EmptyCard Icon={Store} heading={noGroupText.heading}>
      <TextWithCommand text={noGroupText.explanation} />
    </EmptyCard>
  );
}
