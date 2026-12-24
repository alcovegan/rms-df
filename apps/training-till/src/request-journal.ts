/** The till may work for weeks. */
const MAX_ENTRIES = 10_000;

export interface JournalEntry {
  readonly method: string;
  readonly path: string;
  readonly status: number;
  /** Milliseconds since the epoch: the arrival of the request and the moment before its answer leaves. */
  readonly startedAt: number;
  readonly finishedAt: number;
}

interface Started extends Omit<JournalEntry, 'status' | 'finishedAt'> {
  answer?: Pick<JournalEntry, 'status' | 'finishedAt'>;
}

/** Who has asked iiko for what. Two entries that overlap show a client that did not wait for its answer. */
export class RequestJournal {
  #entries: Started[] = [];

  /** Returns the function to call when the answer is ready. */
  begin(method: string, path: string): (status: number) => void {
    const entry: Started = { method, path, startedAt: Date.now() };
    this.#entries = [...this.#entries, entry].slice(-MAX_ENTRIES);
    return (status) => {
      entry.answer = { status, finishedAt: Date.now() };
    };
  }

  /** Answered requests in the order of their arrival. */
  read(): JournalEntry[] {
    return this.#entries.flatMap(({ answer, ...entry }) => (answer ? [{ ...entry, ...answer }] : []));
  }

  empty(): void {
    this.#entries = [];
  }
}
