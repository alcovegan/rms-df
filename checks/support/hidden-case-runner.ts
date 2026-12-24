import { isDeepStrictEqual } from 'node:util';

import { calculations } from '../../packages/domain/src/index.ts';
import type { HiddenCase, RunnerMessage } from './hidden-case.ts';

/**
 * Does one calculation in a process of its own whose output goes nowhere. The code of a calculation belongs to the author
 * who must not see the numbers, and it may print anything, throw anything, never return or end the process.
 */

function hasPassed({ calculation, input, expected }: HiddenCase): boolean {
  if (!Object.hasOwn(calculations, calculation)) return false;
  try {
    return isDeepStrictEqual(calculations[calculation]?.(input), expected);
  } catch {
    // The reason may quote the number, so only the failure is reported.
    return false;
  }
}

function say(message: RunnerMessage): void {
  process.send?.(message);
}

process.once('message', (hiddenCase: HiddenCase) => {
  say(hasPassed(hiddenCase) ? 'passed' : 'failed');
  process.disconnect?.();
});
say('ready');
