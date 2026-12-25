import { createHash } from 'node:crypto';

import { add, type Amount, ZERO } from './amount.ts';
import { dayOfTill, timeOfTill } from './days.ts';

export interface Line {
  readonly dishCode: string;
  readonly dishName: string;
  readonly quantity: Amount;
  readonly sum: Amount;
}

export interface Receipt {
  /** Null for a receipt without a number. */
  readonly number: number | null;
  /** When it was paid, local time without a zone. Left out: when the shift was closed. */
  readonly closedAt?: string;
  readonly lines: readonly Line[];
}

export interface Shift {
  readonly number: number;
  /** The day the sales belong to. It may differ from the day of opening. */
  readonly accountingDay: string;
  /** Local time without a zone, printed exactly as it was given. */
  readonly openedAt: string;
  readonly closedAt: string | null;
  /** UUID of the place where the till works. */
  readonly pointOfSale?: string;
  readonly receipts: readonly Receipt[];
}

/** The same shift has the same id after every correction and in every till. */
export function idOf({ accountingDay, number }: Pick<Shift, 'accountingDay' | 'number'>): string {
  const digest = createHash('sha256').update(`${accountingDay} ${number}`).digest('hex');
  return digest.slice(0, 32).replace(/^(.{8})(.{4})(.{4})(.{4})/, '$1-$2-$3-$4-');
}

export function totalOf({ receipts }: Shift): Amount {
  return receipts.flatMap(({ lines }) => lines).reduce((total, { sum }) => add(total, sum), ZERO);
}

export function closeTimeOf({ openedAt, closedAt }: Shift, receipt: Receipt): string {
  return receipt.closedAt ?? closedAt ?? openedAt;
}

/** Guests pay one after the other. A receipt that knows its own time keeps it. */
export function spreadOverShift(shift: Shift): Shift {
  const [start, end] = [shift.openedAt, shift.closedAt ?? shift.openedAt].map((time) => Date.parse(`${time}Z`)) as [number, number];
  const step = (end - start) / (shift.receipts.length + 1);
  const receipts = shift.receipts.map((receipt, index) => {
    const closedAt = new Date(start + step * (index + 1)).toISOString().replace('Z', '');
    return { closedAt, ...receipt };
  });
  return { ...shift, receipts };
}

interface Delivery {
  readonly shifts: readonly Shift[];
  readonly arrivesAt: number;
}

/** What has happened at the till. Sales may reach the report later than the shift reaches the list. */
export class ShiftRegister {
  #shifts: readonly Shift[];
  /** From the oldest to the newest. Until the last one arrives, the report shows the one before it. */
  #deliveries: readonly Delivery[];

  constructor(shifts: readonly Shift[]) {
    this.#shifts = shifts;
    this.#deliveries = [{ shifts, arrivesAt: 0 }];
  }

  replace(shifts: readonly Shift[], salesDelayMs: number): void {
    this.#shifts = shifts;
    this.#deliveries = [...this.#deliveries, { shifts, arrivesAt: Date.now() + salesDelayMs }];
  }

  /** One more receipt in the open shift of today. If there is none, it is opened. */
  sell(line: Line, now: Date, salesDelayMs: number): { readonly shift: Shift; readonly receipt: Receipt } {
    const time = timeOfTill(now);
    const open = this.#openShiftOf(now);
    const nextNumber = Math.max(0, ...this.#shifts.map(({ number }) => number)) + 1;
    const before = open ?? { number: nextNumber, accountingDay: dayOfTill(now), openedAt: time, closedAt: null, receipts: [] };
    const receiptNumber = Math.max(0, ...before.receipts.map(({ number }) => number ?? 0)) + 1;
    const receipt: Receipt = { number: receiptNumber, closedAt: time, lines: [line] };
    const shift = { ...before, receipts: [...before.receipts, receipt] };
    this.replace([...this.#shifts.filter((other) => other !== open), shift], salesDelayMs);
    return { shift, receipt };
  }

  /** Undefined if no shift of today is open. */
  close(now: Date): Shift | undefined {
    const open = this.#openShiftOf(now);
    if (!open) return undefined;
    const shift = { ...open, closedAt: timeOfTill(now) };
    this.replace(this.#shifts.map((other) => (other === open ? shift : other)), 0);
    return shift;
  }

  #openShiftOf(now: Date): Shift | undefined {
    return this.#shifts.findLast(({ accountingDay, closedAt }) => closedAt === null && accountingDay === dayOfTill(now));
  }

  /** What the list of shifts knows. */
  get shifts(): readonly Shift[] {
    return this.#shifts;
  }

  /** What the report of sales knows. */
  get reportedShifts(): readonly Shift[] {
    const last = this.#deliveries.findLastIndex(({ arrivesAt }) => arrivesAt <= Date.now());
    this.#deliveries = this.#deliveries.slice(Math.max(last, 0));
    return last < 0 ? [] : (this.#deliveries[0]?.shifts ?? []);
  }
}
