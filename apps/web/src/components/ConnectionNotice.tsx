import { DatabaseZap, ServerOff } from 'lucide-react';
import type { ReactNode } from 'react';

import { Notice } from '@/components/Notice.tsx';
import { stateTexts } from '@/system/texts.ts';
import { TextWithCommand } from '@/system/TextWithCommand.tsx';

interface ConnectionNoticeProps {
  readonly state: 'server-down' | 'database-down';
  /** What it means for this page. */
  readonly children?: ReactNode;
}

/** The same words on every page, together with what to do. */
export function ConnectionNotice({ state, children }: ConnectionNoticeProps) {
  const { heading, explanation } = stateTexts[state];
  return (
    <Notice Icon={state === 'server-down' ? ServerOff : DatabaseZap} heading={heading}>
      <TextWithCommand text={explanation} /> {children}
    </Notice>
  );
}
