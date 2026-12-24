import { Store } from 'lucide-react';

import { EmptyCard } from '@/components/EmptyCard.tsx';
import { TextWithCommand } from '@/system/TextWithCommand.tsx';

import { noGroupText } from './texts.ts';

export function NoGroup() {
  return (
    <EmptyCard Icon={Store} heading={noGroupText.heading}>
      <TextWithCommand text={noGroupText.explanation} />
    </EmptyCard>
  );
}
