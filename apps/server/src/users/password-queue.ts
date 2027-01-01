/** For whoever finds the queue full. */
export const BUSY_RETRY_SECONDS = 5;

/** Too many others wait already. */
export class TooBusyError extends Error {
  constructor() {
    super('Too many passwords are being checked');
    this.name = 'TooBusyError';
  }
}

/** Does a piece of work as soon as it is its turn. Rejects with `TooBusyError` at once if the queue is full. */
export type InTurn = <T>(work: () => Promise<T>) => Promise<T>;

export interface PasswordQueueOptions {
  /** Each of them takes one core and 32 MiB. */
  readonly atOnce: number;
  /** Everybody beyond that is sent away: otherwise somebody could fill the memory with requests that wait. */
  readonly mostWaiting: number;
}

/** Checking a password is slow on purpose, so it must not take the whole server with it. */
export function createPasswordQueue({ atOnce, mostWaiting }: PasswordQueueOptions): InTurn {
  const waiting: (() => void)[] = [];
  let working = 0;
  return async (work) => {
    if (working >= atOnce) {
      if (waiting.length >= mostWaiting) throw new TooBusyError();
      // Whoever leaves hands its place over, so nobody who comes at that moment gets in between.
      await new Promise<void>((resolve) => void waiting.push(resolve));
    } else {
      working += 1;
    }
    try {
      return await work();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else working -= 1;
    }
  };
}
