import type { SaleLine, TillShift } from './till.ts';

/** Exact numbers have one spelling here, so equal lines have equal texts. */
function describeLine({ receiptNumber, dishCode, dishName, quantity, sum }: SaleLine): string {
  return JSON.stringify([receiptNumber, dishCode, dishName, quantity, sum]);
}

function describe({ number, accountingDay, openedAt, closedAt, receiptCount, saleLines }: ShiftContent): string {
  // The till promises no order of the lines.
  const lines = saleLines.map(describeLine).toSorted();
  return JSON.stringify([number, accountingDay, openedAt, closedAt, receiptCount, lines]);
}

/** Without what only describes the answer of the till: its own sum may name what the report does not know yet. */
export type ShiftContent = Omit<TillShift, 'tillShiftId' | 'declaredTotal'>;

/** Whether the till says about a shift what it has said before. If not, the shift gets a new version. */
export function hasSameContent(one: ShiftContent, other: ShiftContent): boolean {
  return describe(one) === describe(other);
}
