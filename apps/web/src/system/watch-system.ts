import { keepAsking } from '../lib/keep-asking.ts';

import type { SystemStatus } from './check-system.ts';

export interface WatchOptions {
  readonly check: () => Promise<SystemStatus>;
  readonly onStatus: (status: SystemStatus) => void;
  /** Time between an answer and the next question. */
  readonly pauseMs: number;
}

/** Keeps asking until the returned function is called. */
export function watchSystem({ check, onStatus, pauseMs }: WatchOptions): () => void {
  return keepAsking({ ask: check, onAnswer: onStatus, pauseMs });
}
