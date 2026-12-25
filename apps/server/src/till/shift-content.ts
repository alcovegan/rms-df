import type { SaleLine, TillShift } from './till.ts';

/**
 * The moments and the point of sale are left out: they are compared by themselves, because a shift may have come before
 * RMS asked for them. Exact numbers have one spelling here, so equal lines have equal texts.
 */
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

/** Every line with the same number has the same moment. */
function momentsOf({ saleLines }: ShiftContent): ReadonlyMap<number | null, string> {
  return new Map(saleLines.flatMap(({ receiptNumber, soldAt }) => (soldAt ? [[receiptNumber, soldAt] as const] : [])));
}

/** Two tellings of one thing. What is not told contradicts nothing. */
function isContradiction(one: string | null | undefined, other: string | null | undefined): boolean {
  return Boolean(one) && Boolean(other) && one !== other;
}

/** Whether the till says about a shift what it has said before. If not, the shift gets a new version. */
export function hasSameContent(one: ShiftContent, other: ShiftContent): boolean {
  if (describe(one) !== describe(other) || isContradiction(one.pointOfSaleId, other.pointOfSaleId)) return false;
  const moments = momentsOf(other);
  return [...momentsOf(one)].every(([receiptNumber, soldAt]) => !isContradiction(soldAt, moments.get(receiptNumber)));
}

/** Whether the till tells about the same shift what RMS did not know: when something was sold, or where the till works. */
export function tellsMore(known: ShiftContent, loaded: ShiftContent): boolean {
  if (!known.pointOfSaleId && loaded.pointOfSaleId) return true;
  const moments = momentsOf(known);
  return [...momentsOf(loaded).keys()].some((receiptNumber) => !moments.has(receiptNumber));
}

/** The loaded shift with what only RMS still knows: a till that says less than before must not make it forget. */
export function completeWith<Loaded extends ShiftContent>(loaded: Loaded, known: ShiftContent): Loaded {
  const moments = momentsOf(known);
  return {
    ...loaded,
    pointOfSaleId: loaded.pointOfSaleId ?? known.pointOfSaleId ?? null,
    saleLines: loaded.saleLines.map((line) => ({ ...line, soldAt: line.soldAt ?? moments.get(line.receiptNumber) ?? null })),
  };
}
