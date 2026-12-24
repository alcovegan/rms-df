/** One thing the system consists of: a check, a container or a process. */
export interface Part {
  readonly name: string;
  /** Resolves when the part is ready to be used. Has to give up soon after `stopping` is aborted. */
  start(signals: { readonly stopping: AbortSignal }): Promise<void>;
  /** Is called even if `start` has failed or was interrupted. `hurry` is aborted by the second Ctrl+C. */
  stop?(signals: { readonly hurry: AbortSignal }): Promise<void>;
  /** Resolves with an explanation when the part ends by itself, which the system does not survive. */
  readonly ended?: Promise<string>;
}

export interface RunOptions {
  readonly stopping: AbortSignal;
  readonly hurry: AbortSignal;
  readonly onReady: () => void;
  readonly reportProblem: (message: string) => void;
}

function whenAborted(signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) resolve();
    else signal.addEventListener('abort', () => resolve(), { once: true });
  });
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Starts the parts one by one, waits for a request to stop and stops them in the opposite order. Whatever goes wrong,
 * every part that has begun to start is stopped before the function returns.
 */
export async function runParts(parts: readonly Part[], options: RunOptions): Promise<'stopped' | 'failed'> {
  const { stopping, hurry, onReady, reportProblem } = options;
  const begun: Part[] = [];
  let result: 'stopped' | 'failed' = 'stopped';

  const failWhenAnyEnds = async (): Promise<never> => {
    const endings = begun.flatMap(({ ended }) => (ended ? [ended] : []));
    // Without endings the promise stays pending, exactly as Promise.race([]) does.
    throw new Error(await Promise.race(endings));
  };

  try {
    for (const part of parts) {
      if (stopping.aborted) break;
      begun.push(part);
      await Promise.race([part.start({ stopping }), failWhenAnyEnds()]);
    }
    if (!stopping.aborted) {
      onReady();
      await Promise.race([whenAborted(stopping), failWhenAnyEnds()]);
    }
  } catch (error) {
    // After a request to stop, an interrupted start is what was asked for.
    if (!stopping.aborted) {
      reportProblem(messageOf(error));
      result = 'failed';
    }
  }

  for (const part of begun.toReversed()) {
    try {
      await part.stop?.({ hurry });
    } catch (error) {
      reportProblem(messageOf(error));
      result = 'failed';
    }
  }
  return result;
}
