import { type Till, type TillAnswer, TillFailure, TILL_PROBLEMS } from './till.ts';
import { firstMomentToAskAbout } from './till-period.ts';

/** Timers stand still while the computer sleeps, so a long pause looks at the clock from time to time. */
const CLOCK_CHECK_MS = 5_000;

/**
 * `waiting`: the till has not been asked since the start. `not_saved`: the till is fine, but RMS could not write its shifts.
 */
export const EXCHANGE_STATES = ['waiting', 'ok', ...TILL_PROBLEMS, 'not_saved'] as const;
export type ExchangeState = (typeof EXCHANGE_STATES)[number];

export interface ExchangeReport {
  /** How the last attempt has ended. */
  readonly state: ExchangeState;
  /** Undefined if there was no success since the start of the server. */
  readonly lastSuccessAt: string | undefined;
  /** Null before the end of the first attempt. */
  readonly nextAttemptAt: string | null;
}

export const NOT_ASKED_YET: ExchangeReport = { state: 'waiting', lastSuccessAt: undefined, nextAttemptAt: null };

/** What RMS remembers from the earlier visits, also after a restart. */
export interface ExchangeMemory {
  /** The same UUID for ever. */
  readonly visitorId: string;
  /** Undefined before the first success. */
  readonly lastSuccessAt: string | undefined;
  /** Something new is asked about all shifts since then, until it succeeds once. */
  readonly asksAgainSince?: string | undefined;
  /** Moments of opening of the shifts that are open as far as RMS knows. */
  readonly openShifts: readonly string[];
}

export interface SaveResult {
  /** By the clock of the database. */
  readonly savedAt: string;
  /** How many shifts are new or have changed. */
  readonly changedShifts: number;
  /** Numbers of the shifts whose sales have vanished without an explanation. RMS keeps what it had. */
  readonly refusedShifts: readonly number[];
}

export interface ShiftStore {
  readMemory(): Promise<ExchangeMemory>;
  /**
   * Saves all the shifts together or none of them. What has not changed is not written again. It is a success to count from
   * only if no shift was refused, by the till or here.
   */
  save(answer: TillAnswer): Promise<SaveResult>;
}

interface Log {
  info(details: object, message: string): void;
  warn(details: object, message: string): void;
  error(details: object, message: string): void;
}

export interface ExchangeOptions {
  readonly till: Till;
  readonly store: ShiftStore;
  /** The pause after a success and after a failure. */
  readonly pollSeconds: number;
  readonly retrySeconds: number;
  readonly log: Log;
}

export interface Exchange {
  readonly report: ExchangeReport;
  /** Ends the visit to the till that may be going on, and waits until its place is given back. */
  stop(): Promise<void>;
}

/** Ends after the time by either clock, or as soon as the signal says so. */
async function pause(durationMs: number, signal: AbortSignal): Promise<void> {
  const startedAt = Date.now();
  let left = durationMs;
  while (left > 0 && !signal.aborted && Date.now() - startedAt < durationMs) {
    const step = Math.min(left, CLOCK_CHECK_MS);
    await new Promise<void>((resolve) => {
      const end = (): void => {
        clearTimeout(timer);
        signal.removeEventListener('abort', end);
        resolve();
      };
      const timer = setTimeout(end, step);
      signal.addEventListener('abort', end);
    });
    left -= step;
  }
}

function addSeconds(moment: string | number, seconds: number): string {
  return new Date(new Date(moment).getTime() + seconds * 1_000).toISOString();
}

/** The till has answered, and its shifts could not be written. */
class SaveFailure extends Error {
  constructor(cause: unknown) {
    super('could not save', { cause });
    this.name = 'SaveFailure';
  }
}

/** Asks the till again and again: it tells nobody about new sales by itself. Never two visits at once. */
export function startExchange({ till, store, pollSeconds, retrySeconds, log }: ExchangeOptions): Exchange {
  const stopping = new AbortController();
  let report = NOT_ASKED_YET;

  /** Returns the pause before the next visit. */
  async function visit(): Promise<number> {
    const { visitorId, lastSuccessAt, asksAgainSince, openShifts } = await store.readMemory();
    const since = firstMomentToAskAbout(lastSuccessAt, Date.now(), asksAgainSince);
    const answer = await till.readShifts({ visitorId, stopping: stopping.signal, since, openShifts });
    if (answer.leftovers.length > 0) log.warn({ leftovers: answer.leftovers }, 'sales that belong to no shift of the till');

    const { savedAt, changedShifts, refusedShifts } = await store.save(answer).catch((error: unknown) => {
      throw new SaveFailure(error);
    });
    if (changedShifts > 0) log.info({ shifts: answer.shifts.length, changedShifts }, 'the till has something new');
    const refused = [...answer.refusedShifts, ...refusedShifts];
    if (refused.length === 0) {
      report = { state: 'ok', lastSuccessAt: savedAt, nextAttemptAt: addSeconds(savedAt, pollSeconds) };
      return pollSeconds;
    }
    report = { ...report, state: 'till_answer_wrong', nextAttemptAt: addSeconds(savedAt, retrySeconds) };
    log.warn({ shifts: refused, nextAttemptAt: report.nextAttemptAt }, 'the till is not to be believed about these shifts');
    return retrySeconds;
  }

  function noteFailure(error: unknown): void {
    const nextAttemptAt = addSeconds(Date.now(), retrySeconds);
    if (error instanceof TillFailure) {
      log.warn({ problem: error.problem, reason: error.message, nextAttemptAt }, 'the till gave no shifts');
      report = { ...report, state: error.problem, nextAttemptAt };
      return;
    }
    if (error instanceof SaveFailure) {
      log.error({ err: error.cause, nextAttemptAt }, 'could not save the shifts of the till');
      report = { ...report, state: 'not_saved', nextAttemptAt };
      return;
    }
    // The database did not answer before the till was asked, so there is nothing new to say about the exchange.
    log.error({ err: error, nextAttemptAt }, 'could not begin to ask the till');
    report = { ...report, nextAttemptAt };
  }

  async function run(): Promise<void> {
    while (!stopping.signal.aborted) {
      let seconds = retrySeconds;
      try {
        seconds = await visit();
      } catch (error) {
        // The visit was cut off by the stop itself.
        if (stopping.signal.aborted) return;
        noteFailure(error);
      }
      await pause(seconds * 1_000, stopping.signal);
    }
  }
  const finished = run();

  return {
    get report() {
      return report;
    },
    stop() {
      stopping.abort();
      return finished;
    },
  };
}
