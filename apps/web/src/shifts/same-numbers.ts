import type { ExactNumber } from '../lib/exact-number.ts';
import { formatMoney } from '../lib/format.ts';

interface ShownNumbers {
  readonly total: ExactNumber;
  readonly receiptCount: number;
}

/** Whether a person reads the same sum and the same number of receipts twice, although the till has changed something. */
export function hasSameNumbers(one: ShownNumbers, other: ShownNumbers): boolean {
  return one.receiptCount === other.receiptCount && formatMoney(one.total) === formatMoney(other.total);
}
