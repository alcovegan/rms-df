import { type Memory, type QuestionView, useQuestion } from '@/lib/use-question.ts';

import { askShifts, type ShiftsReport } from './ask-shifts.ts';

const memory: Memory<ShiftsReport> = { data: undefined };
const ask = () => askShifts(fetch);

export function useShifts(): QuestionView<ShiftsReport> {
  return useQuestion(memory, ask);
}
