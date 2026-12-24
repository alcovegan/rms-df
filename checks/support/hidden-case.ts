/** One hidden number, as it is written in its file. */
export interface HiddenCase {
  readonly scenario: string;
  readonly calculation: string;
  readonly input: unknown;
  readonly expected: unknown;
}

/** The runner says first that the calculations are loaded, and then how the case has ended. */
export type RunnerMessage = 'ready' | 'passed' | 'failed';

export function isHiddenCase(value: unknown): value is HiddenCase {
  if (typeof value !== 'object' || value === null) return false;
  if (!('scenario' in value && 'calculation' in value && 'input' in value && 'expected' in value)) return false;
  return typeof value.scenario === 'string' && typeof value.calculation === 'string';
}
