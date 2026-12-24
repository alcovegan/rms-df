import { type Decimal, decimal } from '@rms/domain';

import type { Leftover, TillShift } from '../till/till.ts';
import { addDays, dayOf, toUtc, toUtcAfter } from './local-time.ts';
import type { CashShift, LineReportRow, ShiftReportRow } from './wire-format.ts';

/** iiko may round every cell of a report on its own: a sum to kopecks, a quantity to grams. That is half of one per line. */
const TOLERANCE_PER_LINE = { DishDiscountSumInt: '0.005', DishAmountInt: '0.0005' } as const;
const COMPARED = ['DishDiscountSumInt', 'DishAmountInt'] as const;

/** Sales of one shift number on one accounting day, as both reports show them. */
interface SalesGroup {
  readonly shiftNumber: number | null;
  readonly accountingDay: string;
  readonly row: ShiftReportRow | undefined;
  readonly lines: readonly LineReportRow[];
}

export interface Reports {
  readonly shiftRows: readonly ShiftReportRow[];
  readonly lineRows: readonly LineReportRow[];
}

function keyOf(day: string, number: number | null | undefined): string {
  return `${day} ${number ?? ''}`;
}
const keyOfRow = (row: Pick<ShiftReportRow, 'OpenDate.Typed' | 'SessionNum'>): string =>
  keyOf(row['OpenDate.Typed'], row.SessionNum);

function groupSales({ shiftRows, lineRows }: Reports): Map<string, SalesGroup> {
  const rows = new Map(shiftRows.map((row) => [keyOfRow(row), row]));
  const lines = Map.groupBy(lineRows, keyOfRow);
  const members = new Map([...lineRows, ...shiftRows].map((row) => [keyOfRow(row), row]));
  return new Map(
    [...members].map(([key, member]) => [
      key,
      {
        shiftNumber: member.SessionNum ?? null,
        accountingDay: member['OpenDate.Typed'],
        row: rows.get(key),
        lines: lines.get(key) ?? [],
      },
    ]),
  );
}

/**
 * Whether both reports tell about the same sales. They are two questions, and the till goes on selling in between: taken
 * together they would make a shift that never was.
 */
function isConsistent({ row, lines }: SalesGroup): boolean {
  if (!row || lines.length === 0) return false;
  return COMPARED.every((field) => {
    const difference = lines.reduce((rest: Decimal, line) => rest.minus(line[field]), row[field]).absolute();
    return !difference.isMoreThan(decimal(TOLERANCE_PER_LINE[field]).times(String(lines.length)));
  });
}

/**
 * Finds the sales of every shift. The list names no accounting day and the report names no id, so all they share is the
 * number, and it repeats. The accounting day is the day of opening, or the next one if the shift was opened late in the
 * evening, or the previous one if it was opened after midnight. Every group of sales goes to one shift at most.
 */
function matchSales(shifts: readonly CashShift[], groups: ReadonlyMap<string, SalesGroup>): ReadonlyMap<CashShift, SalesGroup> {
  const matched = new Map<CashShift, SalesGroup>();
  const taken = new Set<string>();
  for (const daysAway of [0, 1, -1]) {
    for (const shift of shifts) {
      const key = keyOf(addDays(dayOf(shift.openDate), daysAway), shift.sessionNumber);
      const group = groups.get(key);
      if (!group || taken.has(key) || matched.has(shift)) continue;
      matched.set(shift, group);
      taken.add(key);
    }
  }
  return matched;
}

/** From the words of iiko to those of RMS. */
function toTillShift(shift: CashShift, group: SalesGroup | undefined, timeZone: string): TillShift {
  const openedAt = toUtc(shift.openDate, timeZone);
  return {
    tillShiftId: shift.id.toLowerCase(),
    number: shift.sessionNumber,
    accountingDay: group?.accountingDay ?? null,
    openedAt,
    closedAt: shift.closeDate ? toUtcAfter(openedAt, shift.closeDate, timeZone) : null,
    receiptCount: group?.row?.UniqOrderId ?? 0,
    declaredTotal: shift.payOrders ?? null,
    saleLines: (group?.lines ?? []).map((line) => ({
      receiptNumber: line.OrderNum ?? null,
      dishCode: line.DishCode ?? null,
      dishName: line.DishName ?? null,
      quantity: line.DishAmountInt,
      sum: line.DishDiscountSumInt,
    })),
  };
}

export interface JoinedShift {
  readonly source: CashShift;
  readonly shift: TillShift;
  /** False if the two reports contradict each other about it. */
  readonly isConsistent: boolean;
}

export interface Joined {
  readonly shifts: readonly JoinedShift[];
  readonly leftovers: readonly Leftover[];
}

export function joinSales(shifts: readonly CashShift[], reports: Reports, timeZone: string): Joined {
  const groups = groupSales(reports);
  const matched = matchSales(shifts, groups);
  const used = new Set(matched.values());
  return {
    shifts: shifts.map((source) => {
      const group = matched.get(source);
      return { source, shift: toTillShift(source, group, timeZone), isConsistent: !group || isConsistent(group) };
    }),
    leftovers: [...groups.values()]
      .filter((group) => !used.has(group))
      .map(({ shiftNumber, accountingDay, lines }) => ({ shiftNumber, accountingDay, lines: lines.length })),
  };
}
