import { UserRound } from 'lucide-react';
import { useEffect, useRef } from 'react';

import { Notice } from '@/components/Notice.tsx';

import { describeReplaced, replacedExplanation } from './texts.ts';

/** Somebody else has signed in in another tab, and the page goes on as they. Takes the focus: the page below is a new one. */
export function ReplacedNotice({ name }: { readonly name: string }) {
  const notice = useRef<HTMLDivElement>(null);
  useEffect(() => {
    window.scrollTo(0, 0);
    notice.current?.focus({ preventScroll: true });
  }, []);
  return (
    <div ref={notice} tabIndex={-1} className="outline-none">
      <Notice Icon={UserRound} heading={describeReplaced(name)}>
        {replacedExplanation}
      </Notice>
    </div>
  );
}
