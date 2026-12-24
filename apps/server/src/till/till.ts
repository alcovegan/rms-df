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
  /** Counted by the till: the lines do not tell receipts without a number apart. */
  readonly receiptCount: number;
  readonly saleLines: readonly SaleLine[];
}

export interface VisitOptions {
  /** A UUID, the same at every visit. By it the till recognises a visitor that has not said goodbye. */
  readonly visitorId: string;
  /** Ends the visit early, but politely. */
  readonly stopping: AbortSignal;
}

/** What RMS needs from a till, whoever has made it. */
export interface Till {
  /** Shifts of the last days, each of them whole. Rejects with `TillFailure` if the till did not give all of them. */
  readRecentShifts(options: VisitOptions): Promise<readonly TillShift[]>;
}
