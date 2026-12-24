import { type Till, TillFailure, type TillProblem, type TillShift } from './till.ts';

/** Timers stand still while the computer sleeps, so a long pause looks at the clock from time to time. */
const CLOCK_CHECK_MS = 5_000;

export type ExchangeState = 'waiting' | 'ok' | TillProblem;

export interface ExchangeReport {
  /** What the till has said last. `waiting`: it has not been asked since the start. */
  readonly state: ExchangeState;
  /** Undefined if there was no success since the start of the server. */
  readonly lastSuccessAt: string | undefined;
  /** Null before the end of the first attempt. */
  readonly nextAttemptAt: string | null;
}

export const NOT_ASKED_YET: ExchangeReport = { state: 'waiting', lastSuccessAt: undefined, nextAttemptAt: null };

export interface SaveResult {
  /** By the clock of the database. */
  readonly savedAt: string;
  /** How many shifts are new or corrected. */
  readonly newVersions: number;
}

export interface ShiftStore {
  /** The same UUID for ever, also after a restart. */
  readVisitorId(): Promise<string>;
  /** Saves all of them or nothing. What has not changed is not written again. */
  save(shifts: readonly TillShift[]): Promise<SaveResult>;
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

/** Asks the till again and again: it tells nobody about new sales by itself. Never two visits at once. */
export function startExchange({ till, store, pollSeconds, retrySeconds, log }: ExchangeOptions): Exchange {
  const stopping = new AbortController();
  let report = NOT_ASKED_YET;

  async function visit(): Promise<void> {
    const visitorId = await store.readVisitorId();
    const shifts = await till.readRecentShifts({ visitorId, stopping: stopping.signal });
    const { savedAt, newVersions } = await store.save(shifts);
    if (newVersions > 0) log.info({ shifts: shifts.length, newVersions }, 'the till has something new');
    report = { state: 'ok', lastSuccessAt: savedAt, nextAttemptAt: addSeconds(savedAt, pollSeconds) };
  }

  function noteFailure(error: unknown): void {
    const nextAttemptAt = addSeconds(Date.now(), retrySeconds);
    if (error instanceof TillFailure) {
      log.warn({ problem: error.problem, reason: error.message, nextAttemptAt }, 'the till gave no shifts');
      report = { ...report, state: error.problem, nextAttemptAt };
      return;
    }
    // Most likely the database. It says nothing about the till, and the API tells about the database itself.
    log.error({ err: error, nextAttemptAt }, 'could not save the shifts of the till');
    report = { ...report, nextAttemptAt };
  }

  async function run(): Promise<void> {
    while (!stopping.signal.aborted) {
      let seconds = pollSeconds;
      try {
        await visit();
      } catch (error) {
        // The visit was cut off by the stop itself.
        if (stopping.signal.aborted) return;
        noteFailure(error);
        seconds = retrySeconds;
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
