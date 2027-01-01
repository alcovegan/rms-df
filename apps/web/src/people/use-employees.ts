import { type QuestionView, useQuestion } from '@/lib/use-question.ts';

import { askEmployees, type Employees, employeesMemory } from './ask-employees.ts';

const ask = () => askEmployees(fetch);
/** Another function is another question, and that is asked at once. */
const askAgain = () => askEmployees(fetch);

/** `isOutdated`: something has just been recorded, or the server has said that something is not as the page shows it. */
export function useEmployees(isOutdated = false): QuestionView<Employees> {
  return useQuestion(employeesMemory, isOutdated ? askAgain : ask);
}
