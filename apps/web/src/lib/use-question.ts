import { useEffect, useState } from 'react';

import type { ServerAnswer } from './ask-server.ts';
import { keepAsking } from './keep-asking.ts';

/** With the time limit of one question it keeps the page at most eight seconds behind the server. */
export const PAUSE_MS = 3_000;

/** Outlives the page: whoever comes back sees the same at once, and the browser finds the place in it. */
export interface Memory<T> {
  data: T | undefined;
}

export interface QuestionView<T> {
  readonly state: ServerAnswer<T>['state'] | 'loading';
  /** The last one the server has given. It stays while the server or the database is away. */
  readonly data: T | undefined;
  /** When the server was asked last: «сегодня» and «сейчас» on the page mean this moment. */
  readonly now: Date;
}

/** While something is wrong, a person waits for the page to recover, whatever its usual pause is. */
export function pauseAfter({ state }: Pick<ServerAnswer<unknown>, 'state'>, usualPauseMs: number): number {
  return state === 'answered' ? usualPauseMs : PAUSE_MS;
}

/**
 * Keeps asking the server while somebody sees the page. `ask` has to be the same function as long as the question is the
 * same.
 */
export function useQuestion<T>(memory: Memory<T>, ask: () => Promise<ServerAnswer<T>>, usualPauseMs = PAUSE_MS): QuestionView<T> {
  const [view, setView] = useState<QuestionView<T>>(() => ({ state: 'loading', data: memory.data, now: new Date() }));
  useEffect(
    () =>
      keepAsking({
        ask,
        onAnswer: (answer) => {
          if (answer.state === 'answered') memory.data = answer.data;
          setView({ state: answer.state, data: memory.data, now: new Date() });
        },
        pauseAfter: (answer) => pauseAfter(answer, usualPauseMs),
        page: document,
      }),
    [memory, ask, usualPauseMs],
  );
  return view;
}
