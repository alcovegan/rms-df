/** What this module needs of `document`. */
export type WatchedPage = Pick<Document, 'hidden'> & Pick<EventTarget, 'addEventListener' | 'removeEventListener'>;

export interface KeepAskingOptions<T> {
  /** Never rejects. */
  readonly ask: () => Promise<T>;
  readonly onAnswer: (answer: T) => void;
  /** Milliseconds between an answer and the next question. */
  readonly pauseAfter: (answer: T) => number;
  /** While nobody sees it, no question is repeated. Without it the questions never rest. */
  readonly page?: WatchedPage | undefined;
}

/**
 * Keeps asking until the returned function is called, never twice at a time. A page that is taken out again asks at
 * once: what it shows may be hours old.
 */
export function keepAsking<T>({ ask, onAnswer, pauseAfter, page }: KeepAskingOptions<T>): () => void {
  let isStopped = false;
  let isAsking = false;
  /** The page was taken out while an old question was still on its way. */
  let isOverdue = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const askOnce = async (): Promise<void> => {
    clearTimeout(timer);
    isAsking = true;
    isOverdue = false;
    const answer = await ask();
    isAsking = false;
    if (isStopped) return;
    onAnswer(answer);
    askLater(isOverdue ? 0 : pauseAfter(answer));
  };
  const askLater = (pauseMs: number): void => {
    // Whoever takes the answer may stop the questions, and then none may be left waiting.
    if (!isStopped && !page?.hidden) timer = setTimeout(() => void askOnce(), pauseMs);
  };
  const onVisibility = (): void => {
    if (page?.hidden) clearTimeout(timer);
    else if (isAsking) isOverdue = true;
    else void askOnce();
  };

  page?.addEventListener('visibilitychange', onVisibility);
  void askOnce();

  return () => {
    isStopped = true;
    clearTimeout(timer);
    page?.removeEventListener('visibilitychange', onVisibility);
  };
}
