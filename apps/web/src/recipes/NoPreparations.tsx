import { CookingPot } from 'lucide-react';

import { EmptyCard } from '@/components/EmptyCard.tsx';
import { usePerson } from '@/session/person-context.ts';
import { TextWithCommand } from '@/system/TextWithCommand.tsx';

import { noPreparationsText } from './texts.ts';

/** A group from before the recipes, or no group at all. */
export function NoPreparations() {
  return (
    <EmptyCard Icon={CookingPot} heading={noPreparationsText.heading}>
      <TextWithCommand text={usePerson().isOwner ? noPreparationsText.explanation : noPreparationsText.forOthers} />
    </EmptyCard>
  );
}
