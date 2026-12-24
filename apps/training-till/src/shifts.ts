import { createHash } from 'node:crypto';

import { add, type Amount, ZERO } from './amount.ts';

export interface Line {
  readonly dishCode: string;
  readonly dishName: string;
  readonly quantity: Amount;
  readonly sum: Amount;
}

export interface Receipt {
  /** Null for a receipt without a number. */
  readonly number: number | null;
  readonly lines: readonly Line[];
}

export interface Shift {
  readonly number: number;
  /** The day the sales belong to. It may differ from the day of opening. */
  readonly accountingDay: string;
  /** Local time without a zone, printed exactly as it was given. */
  readonly openedAt: string;
  readonly closedAt: string | null;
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
