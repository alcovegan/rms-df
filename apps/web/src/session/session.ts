import type { Trouble } from '../forms/send.ts';
import { readStored, type TextStorage, writeStored } from '../lib/storage.ts';
import type { SessionAnswer } from './ask-session.ts';
import { accessKey, type Person, personSchema } from './person.ts';

const KEY = 'rms:person';

export interface SessionState {
  /** Undefined: nobody is signed in, or nobody has told yet who it is. */
  readonly person: Person | undefined;
  /** The server has answered, or it is not worth waiting for it any longer. Until then the page shows nothing of anybody. */
  readonly isSettled: boolean;
  /** Why the server has not told it. */
  readonly trouble: Trouble | undefined;
  /** Was signed in on this page until the session ended without them. What they have typed waits for them. */
  readonly ended: Person | undefined;
  /** The person has come in the place of another one: somebody has signed in in another tab. */
  readonly hasReplaced: boolean;
}

export interface Session {
  readonly getState: () => SessionState;
  readonly subscribe: (onChange: () => void) => () => void;
  /** Asks the server who is signed in. Never rejects. */
  readonly check: () => Promise<SessionState>;
  /**
   * The server does not answer: what the page remembers has to be enough for now. If it remembers nobody, it goes on waiting:
   * «Вход» would be wrong for somebody who is signed in.
   */
  readonly settle: () => void;
  /** This page has just signed somebody in. */
  readonly begin: (person: Person) => void;
  /** This page has just signed them out. */
  readonly end: () => void;
  /** Everybody has read that somebody else is signed in now. */
  readonly forgetReplaced: () => void;
}

export interface SessionOptions {
  /** Remembers who it was, so that they see their page also while the server is away. The session itself no script can read. */
  readonly storage: TextStorage | undefined;
  /** Never rejects. */
  readonly ask: () => Promise<SessionAnswer>;
  /** Somebody else is here, or the same person may see something else: nobody has been told of it yet. */
  readonly forget?: () => void;
}

/** Who is signed in, for the whole page. */
export function createSession({ storage, ask, forget }: SessionOptions): Session {
  let state: SessionState = { person: readStored(storage, KEY, personSchema), isSettled: false, trouble: undefined, ended: undefined, hasReplaced: false };
  /** Grows whenever this page signs somebody in or out: an answer from before says nothing about that. */
  let round = 0;
  const listeners = new Set<() => void>();

  const show = (next: SessionState): void => {
    state = next;
    for (const listener of listeners) listener();
  };
  const take = (person: Person | undefined, changes: Partial<SessionState> = {}): void => {
    writeStored(storage, KEY, person);
    const { person: before } = state;
    if (before && (!person || accessKey(before) !== accessKey(person))) forget?.();
    show({ person, isSettled: true, trouble: undefined, ended: undefined, hasReplaced: false, ...changes });
  };

  const takeAnswer = (answer: SessionAnswer): void => {
    const { person: before, hasReplaced, ended } = state;
    if (answer.state !== 'answered') {
      show({ ...state, isSettled: true, trouble: answer.state });
      return;
    }
    const person = answer.data.user ?? undefined;
    // Whoever was only remembered when the page was loaded has not seen anything yet.
    const wasHere = state.isSettled && before !== undefined;
    if (!person) {
      take(undefined, { ended: wasHere ? before : ended });
      return;
    }
    const isSame = before?.id === person.id;
    // The same object as long as nothing is new: pages go by it.
    const isUnchanged = JSON.stringify(before) === JSON.stringify(person);
    take(isUnchanged ? before : person, { hasReplaced: isSame ? hasReplaced : wasHere });
  };

  return {
    getState: () => state,
    subscribe(onChange) {
      listeners.add(onChange);
      return () => void listeners.delete(onChange);
    },
    async check() {
      const askedIn = round;
      const answer = await ask();
      if (askedIn === round) takeAnswer(answer);
      return state;
    },
    settle() {
      if (!state.isSettled && state.person) show({ ...state, isSettled: true });
    },
    begin(person) {
      round += 1;
      take(person);
    },
    end() {
      round += 1;
      take(undefined);
    },
    forgetReplaced() {
      if (state.hasReplaced) show({ ...state, hasReplaced: false });
    },
  };
}
