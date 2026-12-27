import { type Memory, type QuestionView, useQuestion } from '@/lib/use-question.ts';

import { askUsers, type Choices } from './ask-stock.ts';

type People = Pick<Choices, 'users'>;

const memory: Memory<People> = { data: undefined };
const ask = () => askUsers(fetch);
/** People come and go rarely. */
const USUAL_PAUSE_MS = 15_000;

/** Whoever can say that they have done it. For a form that needs neither warehouses nor items. */
export function usePeople(): QuestionView<People> {
  return useQuestion(memory, ask, USUAL_PAUSE_MS);
}
