import { type QuestionView, useQuestion } from '@/lib/use-question.ts';

import { askStructure, type Structure, structureMemory } from './ask-structure.ts';

const ask = () => askStructure(fetch);
/** Another function is another question, and that is asked at once. */
const askAgain = () => askStructure(fetch);

/** `isOutdated`: the server has just said that something is not as the page shows it. */
export function useStructure(isOutdated = false): QuestionView<Structure> {
  return useQuestion(structureMemory, isOutdated ? askAgain : ask);
}
