import { useEffect, useState } from 'react';

import type { ServerAnswer } from '@/lib/ask-server.ts';
import { useIsHeld } from '@/lib/held.ts';
import { keepAsking } from '@/lib/keep-asking.ts';
import { PAUSE_MS } from '@/lib/use-question.ts';

import { type AnyDocument, askDocument } from './ask-document.ts';

export interface DocumentView {
  readonly state: ServerAnswer<unknown>['state'] | 'loading';
  /** Undefined until the server has answered, null if there is no such document. */
  readonly document: AnyDocument | null | undefined;
  /** When it came: «сегодня» on the page means this moment. */
  readonly now: Date;
}

/**
 * The document as it was when the person came to the page. It is not asked for again behind their back: they send the
 * version that they have seen, and the server tells if there is a newer one. `isOutdated`: it has just told so.
 */
export function useDocument(id: string, isOutdated: boolean): DocumentView {
  const [view, setView] = useState<DocumentView>(() => ({ state: 'loading', document: undefined, now: new Date() }));
  const isMissing = view.document === undefined;
  const isHeld = useIsHeld();
  useEffect(() => {
    if (isHeld || (!isMissing && !isOutdated)) return undefined;
    const stop = keepAsking({
      ask: () => askDocument(fetch, id),
      onAnswer: (answer) => {
        if (answer.state === 'answered') stop();
        const { state } = answer;
        setView((before) => ({ state, document: state === 'answered' ? answer.data : before.document, now: new Date() }));
      },
      pauseAfter: () => PAUSE_MS,
      page: document,
    });
    return stop;
  }, [id, isMissing, isOutdated, isHeld]);
  return view;
}
