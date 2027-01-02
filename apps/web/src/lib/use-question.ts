import { useEffect, useState } from 'react';

import type { ServerAnswer } from './ask-server.ts';
import { onForgetting, watchForgetting } from './forgetting.ts';
import { useIsHeld } from './held.ts';
import { keepAsking } from './keep-asking.ts';

/** With the time limit of one question it keeps the page at most eight seconds behind the server. */
export const PAUSE_MS = 3_000;

const MANY = 100;
const PAUSE_OF_MANY_MS = 15_000;

/** A long list is a lot for the mobile internet. */
export function pauseOfList(length: number): number {
  return length > MANY ? PAUSE_OF_MANY_MS : PAUSE_MS;
}

/** Outlives the page: whoever comes back sees the same at once, and the browser finds the place in it. */
export interface Memory<T> {
  data: T | undefined;
}

/** A memory that outlives the page. What one person may see, or saw with their role of before, is not there for the next one. */
export function createMemory<T>(): Memory<T> {
  const memory: Memory<T> = { data: undefined };
  onForgetting(() => (memory.data = undefined));
  return memory;
}

export interface QuestionView<T> {
  readonly state: ServerAnswer<T>['state'] | 'loading';
  /** The last one the server has given. It stays while the server or the database is away. */
  readonly data: T | undefined;
  /** When the server was asked last: «сегодня» and «сейчас» on the page mean this moment. */
  readonly now: Date;
}

/** Milliseconds between an answer and the next question. It may depend on what has come. */
export type Pause<T> = number | ((data: T) => number);

/** While something is wrong, a person waits for the page to recover, whatever its usual pause is. */
export function pauseAfter<T>({ state, data }: { readonly state: ServerAnswer<T>['state']; readonly data?: T }, usualPause: Pause<T>): number {
  if (state !== 'answered') return PAUSE_MS;
  if (typeof usualPause === 'number') return usualPause;
  return data === undefined ? PAUSE_MS : usualPause(data);
}

/**
 * Keeps asking the server while somebody sees the page. `ask` and `usualPause` have to be the same as long as the question
 * is the same: with another one the page asks at once. `ask` is undefined for what belongs to a section that is closed to the
 * person: then nothing is asked, and the page leaves that part out.
 */
export function useQuestion<T>(memory: Memory<T>, ask: ((signal: AbortSignal) => Promise<ServerAnswer<T>>) | undefined, usualPause: Pause<T> = PAUSE_MS): QuestionView<T> {
  const [view, setView] = useState<QuestionView<T>>(() => ({ state: 'loading', data: memory.data, now: new Date() }));
  const isHeld = useIsHeld();
  useEffect(() => {
    if (isHeld || !ask) return undefined;
    const isForgotten = watchForgetting();
    return keepAsking({
      ask,
      onAnswer: (answer) => {
        if (isForgotten()) return;
        if (answer.state === 'answered') memory.data = answer.data;
        setView({ state: answer.state, data: memory.data, now: new Date() });
      },
      pauseAfter: (answer) => pauseAfter(answer, usualPause),
      page: document,
    });
  }, [memory, ask, usualPause, isHeld]);
  return view;
}
