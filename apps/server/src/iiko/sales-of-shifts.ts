import { type Decimal, decimal, sumOf } from '@rms/domain';

import type { Leftover, TillShift } from '../till/till.ts';
import { addDays, dayOf, toUtc, toUtcAfter } from './local-time.ts';
import type { CashShift, LineReportRow, ReceiptReportRow } from './wire-format.ts';

/** iiko may round every cell of a report on its own: a sum to kopecks, a quantity to grams. That is half of one per line. */
const TOLERANCE_PER_LINE = { DishDiscountSumInt: '0.005', DishAmountInt: '0.0005' } as const;
const COMPARED = ['DishDiscountSumInt', 'DishAmountInt'] as const;

/** Sales of one shift number on one accounting day, as both reports show them. */
interface SalesGroup {
  readonly shiftNumber: number | null;
  readonly accountingDay: string;
  readonly receipts: readonly ReceiptReportRow[];
  readonly lines: readonly LineReportRow[];
}

export interface Reports {
  readonly receiptRows: readonly ReceiptReportRow[];
  readonly lineRows: readonly LineReportRow[];
}

function keyOf(day: string, number: number | null | undefined): string {
  return `${day} ${number ?? ''}`;
}
const keyOfRow = (row: Pick<ReceiptReportRow, 'OpenDate.Typed' | 'SessionNum'>): string =>
  keyOf(row['OpenDate.Typed'], row.SessionNum);

function groupSales({ receiptRows, lineRows }: Reports): Map<string, SalesGroup> {
  const receipts = Map.groupBy(receiptRows, keyOfRow);
  const lines = Map.groupBy(lineRows, keyOfRow);
  const members = new Map([...lineRows, ...receiptRows].map((row) => [keyOfRow(row), row]));
  return new Map(
    [...members].map(([key, member]) => [
      key,
      {
        shiftNumber: member.SessionNum ?? null,
        accountingDay: member['OpenDate.Typed'],
        receipts: receipts.get(key) ?? [],
        lines: lines.get(key) ?? [],
      },
    ]),
  );
}

type Rows = Pick<SalesGroup, 'receipts' | 'lines'>;

/** Whether both have the same sums, apart from the rounding of their cells. */
function hasSameSums({ receipts, lines }: Rows): boolean {
  if (receipts.length === 0 || lines.length === 0) return false;
  // The first report has at least one cell for the same sum, and that one alone never tips the scales.
  const roundings = String(lines.length + receipts.length - 1);
  return COMPARED.every((field) => {
    const [one, other] = [receipts, lines].map((rows) => sumOf(rows.map((row) => row[field]))) as [Decimal, Decimal];
    return !one.minus(other).absolute().isMoreThan(decimal(TOLERANCE_PER_LINE[field]).times(roundings));
  });
}

/**
 * Whether both reports tell about the same sales. They are two questions, and the till goes on selling in between: taken
 * together they would make a shift that never was. Receipt by receipt a small difference is found too. A report that names
 * no receipts at all can only be compared as a whole.
 */
function isConsistent({ receipts, lines }: SalesGroup): boolean {
  const namesNothing = receipts.every(({ OrderNum }) => OrderNum == null) && lines.some(({ OrderNum }) => OrderNum != null);
  if (namesNothing) return hasSameSums({ receipts, lines });
  const [receiptsByNumber, linesByNumber] = [Map.groupBy(receipts, numberOf), Map.groupBy(lines, numberOf)];
  const numbers = new Set([...receiptsByNumber.keys(), ...linesByNumber.keys()]);
  return [...numbers].every((number) =>
    hasSameSums({ receipts: receiptsByNumber.get(number) ?? [], lines: linesByNumber.get(number) ?? [] }),
  );
}

/** Null for all receipts without a number: nobody can tell them apart. */
function numberOf({ OrderNum }: Pick<LineReportRow, 'OrderNum'>): number | null {
  return OrderNum ?? null;
}

/** When the receipts were paid, by their numbers: the latest moment if a number comes several times. */
function momentsOf(receipts: readonly ReceiptReportRow[], openedAt: string, timeZone: string): ReadonlyMap<number | null, string> {
  const moments = new Map<number | null, string>();
  for (const row of receipts) {
    if (!row.CloseTime) continue;
    const moment = toUtcAfter(openedAt, row.CloseTime, timeZone);
    const known = moments.get(numberOf(row));
    // Written in the same way, so the later text is the later moment.
    if (known === undefined || known < moment) moments.set(numberOf(row), moment);
  }
  return moments;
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
  const receipts = group?.receipts ?? [];
  const moments = momentsOf(receipts, openedAt, timeZone);
  return {
    tillShiftId: shift.id.toLowerCase(),
    number: shift.sessionNumber,
    accountingDay: group?.accountingDay ?? null,
    openedAt,
    closedAt: shift.closeDate ? toUtcAfter(openedAt, shift.closeDate, timeZone) : null,
    pointOfSaleId: shift.pointOfSale?.toLowerCase() ?? null,
    receiptCount: receipts.reduce((count, { UniqOrderId }) => count + UniqOrderId, 0),
    declaredTotal: shift.payOrders ?? null,
    saleLines: (group?.lines ?? []).map((line) => ({
      receiptNumber: line.OrderNum ?? null,
      dishCode: line.DishCode ?? null,
      dishName: line.DishName ?? null,
      quantity: line.DishAmountInt,
      sum: line.DishDiscountSumInt,
      soldAt: moments.get(numberOf(line)) ?? null,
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
