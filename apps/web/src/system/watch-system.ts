import { keepAsking, type WatchedPage } from '../lib/keep-asking.ts';

import type { SystemStatus } from './check-system.ts';

export interface WatchOptions {
  readonly check: () => Promise<SystemStatus>;
  readonly onStatus: (status: SystemStatus) => void;
  /** Time between an answer and the next question. */
  readonly pauseMs: number;
  /** While nobody sees it, the system is not checked. */
  readonly page?: WatchedPage;
}

/** Keeps asking until the returned function is called. */
export function watchSystem({ check, onStatus, pauseMs, page }: WatchOptions): () => void {
  return keepAsking({ ask: check, onAnswer: onStatus, pauseAfter: () => pauseMs, page });
}
