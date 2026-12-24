import { useEffect, useState } from 'react';

import type { ServerAnswer } from '@/lib/ask-server.ts';
import { keepAsking } from '@/lib/keep-asking.ts';
import { type Memory, PAUSE_MS } from '@/lib/use-question.ts';

import { askChoices, type Choices, isComplete } from './ask-stock.ts';

/** Both forms use the same lists. */
const memory: Memory<Choices> = { data: undefined };

export interface ChoicesView {
  readonly state: ServerAnswer<Choices>['state'] | 'loading';
  readonly choices: Choices | undefined;
}

/**
 * People, warehouses and items to choose from. Asks until everything is there and then leaves the person alone.
 * `isOutdated`: the server knows that something in the lists is gone, so they are asked for once more.
 */
export function useChoices(isOutdated: boolean): ChoicesView {
  const [view, setView] = useState<ChoicesView>(() => ({ state: 'loading', choices: memory.data }));
  useEffect(() => {
    const stop = keepAsking({
      ask: () => askChoices(fetch),
      onAnswer: (answer) => {
        if (answer.state === 'answered') {
          memory.data = answer.data;
          if (isComplete(answer.data)) stop();
        }
        setView({ state: answer.state, choices: memory.data });
      },
      pauseAfter: () => PAUSE_MS,
      page: document,
    });
    return stop;
  }, [isOutdated]);
  return view;
}
