import type { ServerAnswer } from '../lib/ask-server.ts';
import type { JournalPart } from './ask-journal.ts';

export interface JournalList {
  /** Undefined until something has come. */
  readonly part: JournalPart | undefined;
  /** What has become of the last wish to see older entries. */
  readonly older: 'answered' | 'loading' | 'server-down' | 'database-down';
}

export interface JournalListStore {
  readonly getState: () => JournalList;
  readonly subscribe: (onChange: () => void) => () => void;
  /** The latest entries have come once more. */
  readonly takeLatest: (latest: JournalPart) => void;
  /** Asks for the entries before the last one of the list. */
  readonly showOlder: () => Promise<void>;
  /** As if nothing had ever come, and nothing that is on its way comes in any more. */
  readonly forget: () => void;
}

/**
 * Entries never change and never go away, so what is there is kept under the latest ones. Without a common entry nobody
 * knows how many are missing between them: then the list begins anew.
 */
function putOnTop(latest: JournalPart, known: JournalPart): JournalPart {
  const fresh = new Set(latest.entries.map(({ id }) => id));
  const lastCommon = known.entries.findLastIndex(({ id }) => fresh.has(id));
  const rest = lastCommon < 0 ? [] : known.entries.slice(lastCommon + 1);
  return rest.length === 0 ? latest : { entries: [...latest.entries, ...rest], hasOlder: known.hasOlder };
}

/** Everything of the journal that this tab has loaded, without holes. `askOlder` never rejects. */
export function createJournalList(askOlder: (before: string) => Promise<ServerAnswer<JournalPart>>): JournalListStore {
  let state: JournalList = { part: undefined, older: 'answered' };
  /** Grows whenever everything is forgotten. */
  let round = 0;
  const listeners = new Set<() => void>();
  const change = (next: Partial<JournalList>): void => {
    state = { ...state, ...next };
    for (const listener of listeners) listener();
  };

  return {
    getState: () => state,
    subscribe(onChange) {
      listeners.add(onChange);
      return () => void listeners.delete(onChange);
    },
    takeLatest: (latest) => change({ part: state.part ? putOnTop(latest, state.part) : latest }),
    async showOlder() {
      const last = state.part?.entries.at(-1);
      if (!last || !state.part?.hasOlder || state.older === 'loading') return;
      change({ older: 'loading' });
      const askedIn = round;
      const answer = await askOlder(last.id);
      if (askedIn !== round) return;
      if (answer.state !== 'answered') {
        change({ older: answer.state });
        return;
      }
      const { part } = state;
      // The list may have begun anew meanwhile, and then these entries do not belong to its end.
      const isStillLast = part?.entries.at(-1)?.id === last.id;
      const { entries, hasOlder } = answer.data;
      change({ older: 'answered', ...(part && isStillLast && { part: { entries: [...part.entries, ...entries], hasOlder } }) });
    },
    forget() {
      round += 1;
      change({ part: undefined, older: 'answered' });
    },
  };
}
