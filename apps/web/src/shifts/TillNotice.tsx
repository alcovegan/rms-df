import { CloudAlert, FileQuestionMark, HardDrive, KeyRound, type LucideIcon, Unplug } from 'lucide-react';
import type { ReactNode } from 'react';

import { Notice } from '@/components/Notice.tsx';
import { usePerson } from '@/session/person-context.ts';

import type { ExchangeReport } from './ask-shifts.ts';
import { describeNextAttempt } from './notices.ts';
import { isProblem, type Problem } from './problems.ts';
import { problemTexts } from './texts.ts';

const problemIcons: Readonly<Record<Problem, LucideIcon>> = {
  no_free_place: Unplug,
  login_refused: KeyRound,
  till_unavailable: CloudAlert,
  till_answer_wrong: FileQuestionMark,
  not_saved: HardDrive,
};

interface TillNoticeProps {
  readonly exchange: ExchangeReport;
  readonly now: Date;
  /** What it means for this page. */
  readonly children?: ReactNode;
}

/** What is wrong with the exchange with the till, and when RMS tries again. Nothing if all is well. */
export function TillNotice({ exchange, now, children }: TillNoticeProps) {
  const { isOwner } = usePerson();
  if (!isProblem(exchange.state)) return undefined;
  const { heading, explanation, forOthers = explanation } = problemTexts[exchange.state];
  return (
    <Notice Icon={problemIcons[exchange.state]} heading={heading}>
      {children} {isOwner ? explanation : forOthers} <span className="font-medium">{describeNextAttempt(exchange, now)}</span>
    </Notice>
  );
}
