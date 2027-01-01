import type { Refusal, Trouble } from '../forms/send.ts';
import { givingTroubles } from './texts.ts';

/** Why there is no link, in words. */
export function describeGivingTrouble(problem: Trouble | Refusal): string {
  switch (problem) {
    case 'server-down':
    case 'database-down':
    case 'phone_missing':
    case 'owner_only':
      return givingTroubles[problem];
    default:
      return givingTroubles.other;
  }
}
