import type { MorningVenue } from '../morning/ask-morning.ts';
import { planTexts } from './texts.ts';

/** By which target the days before yesterday are measured after this one is recorded. */
export function describeEarlierDays({ target, hasEarlierTarget = target !== null }: Pick<MorningVenue, 'target' | 'hasEarlierTarget'>): string {
  return hasEarlierTarget ? planTexts.daysBefore : planTexts.daysBeforeFirst;
}
