import { isDeepStrictEqual } from 'node:util';

import { calculations } from '../../packages/domain/src/index.ts';
import type { CaseReport, HiddenCase } from './hidden-case.ts';

/**
 * Does the calculations in a process of its own whose output goes nowhere. The code of a calculation belongs to the
 * author who must not see the numbers, and it may print anything, throw anything or end the process.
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

process.once('message', (cases: readonly HiddenCase[]) => {
  for (const [index, hiddenCase] of cases.entries()) {
    process.send?.({ index, hasPassed: hasPassed(hiddenCase) } satisfies CaseReport);
  }
  process.disconnect?.();
});
