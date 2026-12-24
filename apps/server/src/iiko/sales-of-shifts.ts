import type { TillShift } from '../till/till.ts';
import { addDays, dayOf, toUtc } from './local-time.ts';
import type { CashShift, LineReportRow, ShiftReportRow } from './wire-format.ts';

type SalesKey = Pick<ShiftReportRow, 'OpenDate.Typed' | 'SessionNum'>;

/** Kopecks and grams. iiko adds up in binary numbers, so a sum may have a tail like 0.30000000000000004. */
const PLACES_THAT_MATTER = 3;

function keyOf(day: string, number: number): string {
  return `${day} ${number}`;
}
const keyOfRow = (row: SalesKey): string => keyOf(row['OpenDate.Typed'], row.SessionNum);

/**
 * Whether both reports tell about the same sales. They are two questions, and the till goes on selling in between: taken
 * together they would make a shift that never was.
 */
export function areSameSales(shiftRows: readonly ShiftReportRow[], lineRows: readonly LineReportRow[]): boolean {
  const linesByShift = Map.groupBy(lineRows, keyOfRow);
  const isSame = (row: ShiftReportRow): boolean => {
    const lines = linesByShift.get(keyOfRow(row)) ?? [];
    return (['DishAmountInt', 'DishDiscountSumInt'] as const).every((field) => {
      const rest = lines.reduce((left, line) => left.minus(line[field]), row[field]);
      return rest.toFixed(PLACES_THAT_MATTER) === (0).toFixed(PLACES_THAT_MATTER);
    });
  };
  return linesByShift.size === shiftRows.length && shiftRows.every(isSame);
}

/**
 * Finds the sales of every shift. The list names no accounting day and the report names no id, so all they share is the
 * number, and it repeats. The accounting day is the day of opening, or the next one if the shift was opened late in the
 * evening, or the previous one if it was opened after midnight. Every group of sales goes to one shift at most.
 */
function matchSales(shifts: readonly CashShift[], shiftRows: readonly ShiftReportRow[]): ReadonlyMap<CashShift, ShiftReportRow> {
  const free = new Map(shiftRows.map((row) => [keyOfRow(row), row]));
  const matched = new Map<CashShift, ShiftReportRow>();
  for (const daysAway of [0, 1, -1]) {
    for (const shift of shifts) {
      const key = keyOf(addDays(dayOf(shift.openDate), daysAway), shift.sessionNumber);
      const row = free.get(key);
      if (!row || matched.has(shift)) continue;
      matched.set(shift, row);
      free.delete(key);
    }
  }
  return matched;
}

export interface Reports {
  readonly shiftRows: readonly ShiftReportRow[];
  readonly lineRows: readonly LineReportRow[];
}

/** From the words of iiko to those of RMS. */
export function toTillShifts(shifts: readonly CashShift[], { shiftRows, lineRows }: Reports, timeZone: string): TillShift[] {
  const sales = matchSales(shifts, shiftRows);
  const linesByShift = Map.groupBy(lineRows, keyOfRow);
  return shifts.map((shift) => {
    const row = sales.get(shift);
    const lines = row ? (linesByShift.get(keyOfRow(row)) ?? []) : [];
    return {
      tillShiftId: shift.id.toLowerCase(),
      number: shift.sessionNumber,
      accountingDay: row?.['OpenDate.Typed'] ?? null,
      openedAt: toUtc(shift.openDate, timeZone),
      closedAt: shift.closeDate ? toUtc(shift.closeDate, timeZone) : null,
      receiptCount: row?.UniqOrderId ?? 0,
      saleLines: lines.map((line) => ({
        receiptNumber: line.OrderNum ?? null,
        dishCode: line.DishCode ?? null,
        dishName: line.DishName ?? null,
        quantity: line.DishAmountInt,
        sum: line.DishDiscountSumInt,
      })),
    };
  });
}
