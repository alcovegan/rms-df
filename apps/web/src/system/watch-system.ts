import type { SystemStatus } from './check-system.ts';

export interface WatchOptions {
  readonly check: () => Promise<SystemStatus>;
  readonly onStatus: (status: SystemStatus) => void;
  /** Time between an answer and the next question. */
  readonly pauseMs: number;
}

/** Keeps asking until the returned function is called. */
export function watchSystem({ check, onStatus, pauseMs }: WatchOptions): () => void {
  let isStopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const ask = async (): Promise<void> => {
    const status = await check();
    if (isStopped) return;
    onStatus(status);
    timer = setTimeout(() => void ask(), pauseMs);
  };
  void ask();

  return () => {
    isStopped = true;
    clearTimeout(timer);
  };
}
