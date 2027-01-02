import { Truck } from 'lucide-react';

import { EmptyCard } from '@/components/EmptyCard.tsx';
import { usePerson } from '@/session/person-context.ts';
import { TextWithCommand } from '@/system/TextWithCommand.tsx';

import { noSuppliersText } from './texts.ts';

/** A group from before the purchases, or none at all. */
export function NoSuppliers() {
  return (
    <EmptyCard Icon={Truck} heading={noSuppliersText.heading}>
      <TextWithCommand text={usePerson().isOwner ? noSuppliersText.explanation : noSuppliersText.forOthers} />
    </EmptyCard>
  );
}
