export interface KeepAskingOptions<T> {
  readonly ask: () => Promise<T>;
  readonly onAnswer: (answer: T) => void;
  /** Time between an answer and the next question. */
  readonly pauseMs: number;
}

/** Keeps asking until the returned function is called. */
export function keepAsking<T>({ ask, onAnswer, pauseMs }: KeepAskingOptions<T>): () => void {
  let isStopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const askOnce = async (): Promise<void> => {
    const answer = await ask();
    if (isStopped) return;
    onAnswer(answer);
    timer = setTimeout(() => void askOnce(), pauseMs);
  };
  void askOnce();

  return () => {
    isStopped = true;
    clearTimeout(timer);
  };
}
