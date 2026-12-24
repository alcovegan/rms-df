import { type Decimal, decimal } from '@rms/domain';

import type { SaleLine, TillShift } from './till.ts';

export function totalOf(saleLines: readonly SaleLine[]): Decimal {
  return saleLines.reduce((total, { sum }) => total.plus(sum), decimal('0'));
}

/** Exact numbers have one spelling here, so equal lines have equal texts. */
function describeLine({ receiptNumber, dishCode, dishName, quantity, sum }: SaleLine): string {
  return JSON.stringify([receiptNumber, dishCode, dishName, quantity, sum]);
}

function describe({ number, accountingDay, openedAt, closedAt, receiptCount, saleLines }: ShiftContent): string {
  // The till promises no order of the lines.
  const lines = saleLines.map(describeLine).toSorted();
  return JSON.stringify([number, accountingDay, openedAt, closedAt, receiptCount, lines]);
}

export type ShiftContent = Omit<TillShift, 'tillShiftId'>;

/** Whether the till says about a shift what it has said before. If not, the shift gets a new version. */
export function hasSameContent(one: ShiftContent, other: ShiftContent): boolean {
  return describe(one) === describe(other);
}
