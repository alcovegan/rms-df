import type { Decimal } from '@rms/domain';

/** Why there is nothing new from the till. A person has to do something different about each of them. */
export const TILL_PROBLEMS = ['no_free_place', 'login_refused', 'till_unavailable', 'till_answer_wrong'] as const;
export type TillProblem = (typeof TILL_PROBLEMS)[number];

/** The message is for the log only: it may quote the till. */
export class TillFailure extends Error {
  readonly problem: TillProblem;

  constructor(problem: TillProblem, message: string) {
    super(message);
    this.name = 'TillFailure';
    this.problem = problem;
  }
}

/** One dish of one receipt. The same dish in several receipts without a number may come as one line. */
export interface SaleLine {
  /** Repeats in other shifts. Empty for a receipt without a number. */
  readonly receiptNumber: number | null;
  readonly dishCode: string | null;
  readonly dishName: string | null;
  readonly quantity: Decimal;
  /** What the guest has paid for it, discounts included. */
  readonly sum: Decimal;
  /**
   * When the receipt was paid, ISO 8601 in UTC with milliseconds. Receipts with the same number cannot be told apart, so
   * all of them have the latest moment of theirs, and so do all receipts without a number. Empty if the till does not say.
   */
  readonly soldAt?: string | null;
}

export interface TillShift {
  /** Given by the till, stays the same for ever. */
  readonly tillShiftId: string;
  /** Repeats after a while. */
  readonly number: number;
  /** Set by the till, YYYY-MM-DD. Empty until the first sale: only a sale names it. */
  readonly accountingDay: string | null;
  /** ISO 8601 in UTC with milliseconds. */
  readonly openedAt: string;
  /** Empty while the shift is going on. */
  readonly closedAt: string | null;
  /** A UUID: where the till works. Empty if it does not say. */
  readonly pointOfSaleId?: string | null;
  /** Counted by the till: the lines do not tell receipts without a number apart. */
  readonly receiptCount: number;
  readonly saleLines: readonly SaleLine[];
  /** The sum of the shift as its summary names it. Only to compare with: RMS counts by the lines. Null if it is not named. */
  readonly declaredTotal: Decimal | null;
}

/** Sales of one shift number on one day that belong to no shift the till has named. */
export interface Leftover {
  /** Empty for sales outside of any shift. */
  readonly shiftNumber: number | null;
  readonly accountingDay: string;
  readonly lines: number;
}

export interface TillAnswer {
  readonly shifts: readonly TillShift[];
  /** Numbers of the shifts about which the till contradicts itself. They are not among `shifts`. */
  readonly refusedShifts: readonly number[];
  readonly leftovers: readonly Leftover[];
}

export interface VisitOptions {
  /** A UUID, the same at every visit. By it the till recognises a visitor that has not said goodbye. */
  readonly visitorId: string;
  /** Ends the visit early, but politely. */
  readonly stopping: AbortSignal;
}

export interface ReadOptions extends VisitOptions {
  /** Shifts opened from the day of this moment on, ISO 8601. */
  readonly since: string;
  /** Moments of opening of the shifts that RMS still has as open. The older ones are asked about one by one. */
  readonly openShifts: readonly string[];
}

/** What RMS needs from a till, whoever has made it. */
export interface Till {
  /** Shifts, each of them whole. Rejects with `TillFailure` if the till has not answered all the questions. */
  readShifts(options: ReadOptions): Promise<TillAnswer>;
}
