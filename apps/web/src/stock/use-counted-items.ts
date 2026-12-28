import { useCallback, useMemo } from 'react';

import { requestUntil } from '@/lib/request-until.ts';
import { type Memory, useQuestion } from '@/lib/use-question.ts';

import { askCountedItems, type CountedItems } from './ask-counted-items.ts';

const PAUSE_BETWEEN_QUESTIONS_MS = 30_000;

const memory: Memory<CountedItems> = { data: undefined };

/**
 * When the items of the warehouse were counted last, for the hints of a receipt. The page keeps asking: somebody else may
 * count meanwhile. `isRefused`: the server knows something that the page does not, so it is asked once more. Undefined until
 * the answer about this warehouse has come. The form works without it, so nobody hears of a question that has failed.
 */
export function useCountedItems(warehouseId: string, isRefused: boolean): CountedItems | undefined {
  // The refusal says nothing about the answer, but with it the question is another one.
  const question = useMemo(() => ({ warehouseId, isRefused }), [warehouseId, isRefused]);
  const ask = useCallback((signal: AbortSignal) => askCountedItems(requestUntil(signal), question.warehouseId), [question]);
  const { data } = useQuestion(memory, ask, PAUSE_BETWEEN_QUESTIONS_MS);
  return warehouseId !== '' && data?.warehouseId === warehouseId ? data : undefined;
}
