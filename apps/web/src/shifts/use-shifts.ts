import { createMemory, type QuestionView, useQuestion } from '@/lib/use-question.ts';

import { askShifts, type ShiftsReport } from './ask-shifts.ts';

const memory = createMemory<ShiftsReport>();
const ask = () => askShifts(fetch);

export function useShifts(): QuestionView<ShiftsReport> {
  return useQuestion(memory, ask);
}
