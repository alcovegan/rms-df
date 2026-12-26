import { useCallback } from 'react';

import { requestUntil } from '@/lib/request-until.ts';
import { type Memory, type QuestionView, useQuestion } from '@/lib/use-question.ts';

import { askSheet, type Sheet } from './ask-count.ts';
import { USUAL_PAUSE_MS } from './count-memory.ts';

const memory: Memory<Sheet> = { data: undefined };

export interface SheetView {
  readonly state: QuestionView<Sheet>['state'];
  /** Undefined until the list of this warehouse has come, null if there is no such warehouse. */
  readonly items: Sheet['items'] | undefined;
}

/** What there is to be counted. The page keeps asking: a delivery that comes meanwhile brings its items onto the sheet. */
export function useSheet(warehouseId: string): SheetView {
  const ask = useCallback((signal: AbortSignal) => askSheet(requestUntil(signal), warehouseId), [warehouseId]);
  const { state, data } = useQuestion(memory, ask, USUAL_PAUSE_MS);
  // Until the answer about another warehouse comes, the list is not the one of the chosen warehouse.
  return { state, items: data?.warehouseId === warehouseId ? data.items : undefined };
}
