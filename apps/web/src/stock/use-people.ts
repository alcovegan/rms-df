import { useMemo } from 'react';

import { type Memory, type QuestionView, useQuestion } from '@/lib/use-question.ts';
import { usePerson } from '@/session/use-session.ts';

import { askUsers, type Choices } from './ask-stock.ts';

type People = Pick<Choices, 'users'>;

const memory: Memory<People> = { data: undefined };
const ask = () => askUsers(fetch);
/** People come and go rarely. */
const USUAL_PAUSE_MS = 15_000;

/**
 * TEMPORARY, ticket 18, step C: whoever can say that they have done it. That is only the person who is signed in, and without
 * one everybody in the list. For a form that needs neither warehouses nor items.
 */
export function usePeople(): QuestionView<People> {
  const person = usePerson();
  const view = useQuestion(memory, ask, USUAL_PAUSE_MS);
  return useMemo(() => (person ? { ...view, state: 'answered', data: { users: [person] } } : view), [person, view]);
}
