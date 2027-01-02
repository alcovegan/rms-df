import { useEffect, useMemo, useState } from 'react';

import type { ServerAnswer } from '@/lib/ask-server.ts';
import { watchForgetting } from '@/lib/forgetting.ts';
import { useIsHeld } from '@/lib/held.ts';
import { keepAsking } from '@/lib/keep-asking.ts';
import { createMemory, PAUSE_MS } from '@/lib/use-question.ts';

import { askChoices, type Choices, isComplete, mayUse, type Warehouse } from './ask-stock.ts';
import type { WarehouseUse } from './warehouse-uses.ts';

/** Warehouses and items change rarely. */
const USUAL_PAUSE_MS = 15_000;
/** All forms use the same lists. */
const memory = createMemory<Choices>();

export interface ChoicesView {
  readonly state: ServerAnswer<Choices>['state'] | 'loading';
  readonly choices: Choices | undefined;
}

/**
 * Warehouses and items to choose from. Once everything is there, the page hears only of what has changed: a new
 * warehouse or a new name comes in, and a failure does not disturb whoever fills in a form.
 * `isOutdated`: the server knows that something in the lists is gone, so they are asked for once more.
 * `use`: what the form does with a warehouse. Only those where the person may do it can be chosen. Undefined for a form without one.
 * It has to be the same object every time.
 */
export function useChoices(isOutdated: boolean, use: WarehouseUse | undefined): ChoicesView {
  const [view, setView] = useState<ChoicesView>(() => ({ state: 'loading', choices: memory.data }));
  const isHeld = useIsHeld();
  useEffect(() => {
    if (isHeld) return undefined;
    const isForgotten = watchForgetting();
    let isSettled = false;
    return keepAsking({
      ask: () => askChoices(fetch),
      onAnswer: (answer) => {
        if (isForgotten()) return;
        const isNew = answer.state === 'answered' && JSON.stringify(answer.data) !== JSON.stringify(memory.data);
        if (isNew) memory.data = answer.data;
        if (isNew || !isSettled) setView({ state: answer.state, choices: memory.data });
        isSettled ||= answer.state === 'answered' && isComplete(answer.data);
      },
      pauseAfter: () => (isSettled ? USUAL_PAUSE_MS : PAUSE_MS),
      page: document,
    });
  }, [isOutdated, isHeld]);
  const { state, choices } = view;
  const own = useMemo(() => use && choices && { ...choices, warehouses: choices.warehouses.filter((one) => mayUse(one, use)) }, [choices, use]);
  return { state, choices: own ?? choices };
}

/** What the forms have last heard of a warehouse. */
export function findKnownWarehouse(id: string): Warehouse | undefined {
  return memory.data?.warehouses.find((one) => one.id === id);
}
